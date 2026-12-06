import {
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createKeyPairSignerFromBytes,
  createTransactionMessage,
  estimateResourceLimitsFactory,
  getAddressDecoder,
  getBase16Encoder,
  getBase64Decoder,
  getSignatureFromTransaction,
  isAddress,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
} from '@solana/kit';
import {
  deserializeAttestationData,
  fetchAttestation,
  fetchMaybeAttestation,
  fetchMaybeCredential,
  fetchMaybeSchema,
  fetchSchema,
  findAttestationPda,
  findCredentialPda,
  findSchemaPda,
  getCreateAttestationInstruction,
  getCreateCredentialInstruction,
  getCreateSchemaInstruction,
  SchemaDataType,
  serializeAttestationData,
  type Schema,
} from '@solana/attestation';
import { ATTESTER_SECRET_KEY, SAS_CLUSTER, SAS_KNOWN_CREDENTIALS } from '../../config/main-config.ts';
import { sasRpc, sasRpcSubscriptions, withRpcRetry } from './rpc.ts';

export const CREDENTIAL_NAME = 'BreakEvenWalls';
export const SCHEMA_NAME = 'walls-snapshot';
export const SCHEMA_VERSION = 1;
const SCHEMA_DESCRIPTION = 'SHA-256 of a Break-Even Walls snapshot or weekly report payload';
const SCHEMA_FIELDS = ['subject', 'kind', 'method', 'day', 'coverage_bps', 'sha256'];
const SCHEMA_LAYOUT = [
  SchemaDataType.String,
  SchemaDataType.String,
  SchemaDataType.String,
  SchemaDataType.I64,
  SchemaDataType.U16,
  SchemaDataType.String,
];
const CU_FLOOR = 20_000;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export type AttestationKind = 'snapshot' | 'report';
export type AttestationInput = {
  subject: string;
  kind: AttestationKind;
  method: string;
  day: number;
  coverageBps: number;
  sha256: string;
};

let attesterPromise: Promise<KeyPairSigner | null> | null = null;
let schemaCache: Schema | null = null;

/** Attester signer from ATTESTER_SECRET_KEY (64-byte JSON array), or null when unset. */
export function getAttester(): Promise<KeyPairSigner | null> {
  attesterPromise ??= (async () => {
    if (!ATTESTER_SECRET_KEY) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(ATTESTER_SECRET_KEY);
    } catch {
      throw new Error('ATTESTER_SECRET_KEY is not valid JSON');
    }
    const valid =
      Array.isArray(parsed) && parsed.length === 64 && parsed.every((b) => Number.isInteger(b) && b >= 0 && b <= 255);
    if (!valid) throw new Error('ATTESTER_SECRET_KEY must be a JSON array of 64 bytes');
    return createKeyPairSignerFromBytes(new Uint8Array(parsed as number[]));
  })();
  return attesterPromise;
}

/** Credential and schema PDAs for a given authority. */
export async function getSasAddresses(authority: Address): Promise<{ credential: Address; schema: Address }> {
  const [credential] = await findCredentialPda({ authority, name: CREDENTIAL_NAME });
  const [schema] = await findSchemaPda({ credential, name: SCHEMA_NAME, version: SCHEMA_VERSION });
  return { credential, schema };
}

/** Nonce is the sha256 itself as an address, so anyone holding the payload can derive the attestation PDA. */
export const nonceFromSha256 = (sha256: string): Address => {
  if (!SHA256_HEX.test(sha256)) throw new Error('sha256 must be 64 lowercase hex chars');
  return getAddressDecoder().decode(getBase16Encoder().encode(sha256));
};

const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc: sasRpc, rpcSubscriptions: sasRpcSubscriptions });
const estimateLimits = estimateResourceLimitsFactory({ rpc: sasRpc });

/** Sends instructions as one v0 transaction paid by the attester; CU limit is simulated plus 20%. */
export async function sendSasInstructions(payer: KeyPairSigner, instructions: Instruction[]): Promise<string> {
  const { value: latestBlockhash } = await sasRpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const { computeUnitLimit } = await estimateLimits(message, { commitment: 'confirmed' });
  const limited = setTransactionMessageComputeUnitLimit(Math.max(CU_FLOOR, Math.ceil(computeUnitLimit * 1.2)), message);
  const signed = await signTransactionMessageWithSigners(limited);
  assertIsTransactionWithBlockhashLifetime(signed);
  await sendAndConfirm(signed, { commitment: 'confirmed' });
  return getSignatureFromTransaction(signed);
}

/** Creates the credential and schema if missing. Idempotent. */
export async function ensureSasSetup(): Promise<{ authority: Address; credential: Address; schema: Address; created: string[] }> {
  const signer = await getAttester();
  if (!signer) throw new Error('ATTESTER_SECRET_KEY is not set');
  const { credential, schema } = await getSasAddresses(signer.address);
  const created: string[] = [];

  if (!(await fetchMaybeCredential(sasRpc, credential)).exists) {
    const ix = getCreateCredentialInstruction({
      payer: signer,
      credential,
      authority: signer,
      name: CREDENTIAL_NAME,
      signers: [signer.address],
    });
    created.push(`credential ${await sendSasInstructions(signer, [ix])}`);
  }

  const existing = await fetchMaybeSchema(sasRpc, schema);
  if (!existing.exists) {
    const ix = getCreateSchemaInstruction({
      payer: signer,
      authority: signer,
      credential,
      schema,
      name: SCHEMA_NAME,
      description: SCHEMA_DESCRIPTION,
      layout: SCHEMA_LAYOUT,
      fieldNames: SCHEMA_FIELDS,
    });
    created.push(`schema ${await sendSasInstructions(signer, [ix])}`);
  } else if (existing.data.fieldNames.join(',') !== SCHEMA_FIELDS.join(',')) {
    throw new Error(`Schema ${schema} exists with different fields: ${existing.data.fieldNames.join(',')}`);
  }
  return { authority: signer.address, credential, schema, created };
}

async function getOurSchema(schema: Address): Promise<Schema> {
  schemaCache ??= (await fetchSchema(sasRpc, schema)).data;
  return schemaCache;
}

/**
 * Writes one attestation for a payload hash. Returns null when no attester key is configured.
 * Retried as a whole: if a send landed but confirmation hit a 429, the existence check returns it.
 */
export const publishAttestation = (input: AttestationInput) => withRpcRetry('publishAttestation', () => publishOnce(input));

async function publishOnce(
  input: AttestationInput,
): Promise<{ attestation: string; signature: string; cluster: string } | null> {
  const signer = await getAttester();
  if (!signer) return null;
  if (!input.subject || !input.method) throw new Error('subject and method are required');
  if (!Number.isSafeInteger(input.day)) throw new Error('day must be unix seconds');
  if (!Number.isInteger(input.coverageBps) || input.coverageBps < 0 || input.coverageBps > 10_000) {
    throw new Error('coverageBps must be an integer in [0, 10000]');
  }

  const nonce = nonceFromSha256(input.sha256);
  const { credential, schema } = await getSasAddresses(signer.address);
  const [attestation] = await findAttestationPda({ credential, schema, nonce });

  // Same hash means same payload: return the existing attestation and its creation tx.
  if ((await fetchMaybeAttestation(sasRpc, attestation)).exists) {
    const sigs = await sasRpc.getSignaturesForAddress(attestation, { limit: 1000, commitment: 'confirmed' }).send();
    const first = sigs.at(-1);
    if (!first) throw new Error(`Attestation ${attestation} exists but has no signatures`);
    return { attestation, signature: first.signature, cluster: SAS_CLUSTER };
  }

  const data = serializeAttestationData(await getOurSchema(schema), {
    subject: input.subject,
    kind: input.kind,
    method: input.method,
    day: BigInt(input.day),
    coverage_bps: input.coverageBps,
    sha256: input.sha256,
  });
  const ix = getCreateAttestationInstruction({
    payer: signer,
    authority: signer,
    credential,
    schema,
    attestation,
    nonce,
    data,
    expiry: 0,
  });
  const signature = await sendSasInstructions(signer, [ix]);
  return { attestation, signature, cluster: SAS_CLUSTER };
}

const jsonSafe = (v: unknown): unknown =>
  typeof v === 'bigint' ? v.toString() : Array.isArray(v) ? v.map(jsonSafe) : v;

/** Public read of any SAS attestation, decoded with its schema. bigints are returned as strings. */
export async function readAttestation(addr: string) {
  if (!isAddress(addr)) throw new Error(`Invalid attestation address: ${addr}`);
  const att = await fetchAttestation(sasRpc, addr);
  const schema = await fetchSchema(sasRpc, att.data.schema);
  const decoded = deserializeAttestationData<Record<string, unknown>>(schema.data, att.data.data);
  const signer = await getAttester();
  const ours = signer ? await getSasAddresses(signer.address) : null;
  // Credentials we have published: attestations from a rotated attester key still count as ours.
  const known = new Set([...SAS_KNOWN_CREDENTIALS, ...(ours ? [ours.credential] : [])]);
  return {
    address: att.address,
    cluster: SAS_CLUSTER,
    credential: att.data.credential,
    schema: att.data.schema,
    schemaName: schema.data.name,
    schemaVersion: schema.data.version,
    signer: att.data.signer,
    nonce: att.data.nonce,
    expiry: att.data.expiry.toString(),
    // null only when there is nothing to compare against
    issuedByUs: known.size ? known.has(att.data.credential) && schema.data.name === SCHEMA_NAME : null,
    data: Object.fromEntries(Object.entries(decoded).map(([k, v]) => [k, jsonSafe(v)])),
    rawBase64: getBase64Decoder().decode(att.data.data),
  };
}
