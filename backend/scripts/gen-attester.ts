// Generates an attester keypair and prints it to stdout only. Never writes secrets to disk.
import { createKeyPairSignerFromBytes, createKeyPairSignerFromPrivateKeyBytes, getAddressEncoder } from '@solana/kit';

const seed = crypto.getRandomValues(new Uint8Array(32));
const signer = await createKeyPairSignerFromPrivateKeyBytes(seed);
// Solana 64-byte secret key format: 32-byte seed followed by the 32-byte public key.
const secret = new Uint8Array(64);
secret.set(seed, 0);
secret.set(getAddressEncoder().encode(signer.address), 32);

// Round trip proves the bytes load back to the same address.
const check = await createKeyPairSignerFromBytes(secret);
if (check.address !== signer.address) throw new Error('Keypair round trip failed');

console.log(`Attester address: ${signer.address}

Add this line to backend/.env (keep it secret, never commit it):
ATTESTER_SECRET_KEY=${JSON.stringify(Array.from(secret))}

Then fund the address on devnet at https://faucet.solana.com and run: bun run sas:setup`);
