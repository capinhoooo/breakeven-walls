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

