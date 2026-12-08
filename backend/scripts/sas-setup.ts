// One-time, idempotent: creates the SAS credential and schema on SAS_CLUSTER if missing.
import '../dotenv.ts';
import { SAS_CLUSTER, SAS_RPC_URL } from '../src/config/main-config.ts';
import { CREDENTIAL_NAME, ensureSasSetup, getAttester, SCHEMA_NAME, SCHEMA_VERSION } from '../src/lib/solana/attest.ts';
import { sasRpc } from '../src/lib/solana/rpc.ts';

try {
  const signer = await getAttester();
  if (!signer) {
    console.error('ATTESTER_SECRET_KEY is not set. Run `bun run sas:keygen` first.');
    process.exit(1);
  }
  const { value: lamports } = await sasRpc.getBalance(signer.address).send();
  console.log(`Cluster ${SAS_CLUSTER} (${SAS_RPC_URL}), attester ${signer.address}, balance ${Number(lamports) / 1e9} SOL`);
  if (lamports === 0n) {
    console.error('Attester has no SOL. Fund it at https://faucet.solana.com (devnet) and retry.');
    process.exit(1);
  }

  const { credential, schema, created } = await ensureSasSetup();
  console.log(`Credential "${CREDENTIAL_NAME}": ${credential}`);
  console.log(`Schema "${SCHEMA_NAME}" v${SCHEMA_VERSION}: ${schema}`);
  console.log(created.length ? `Created: ${created.join(', ')}` : 'Already set up, nothing created.');
  process.exit(0);
} catch (e) {
  console.error('SAS setup failed:', e instanceof Error ? e.message : e);
  process.exit(1);
}
