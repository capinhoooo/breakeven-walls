import {
  address,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  getAddressDecoder,
  getBase64Encoder,
  isAddress,
  isSolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type Address,
} from '@solana/kit';
import { SAS_RPC_URL, SAS_RPC_WS_URL, SOLANA_RPC_URL } from '../../config/main-config.ts';
import { sleep } from '../../utils/miscUtils.ts';

export const TOKEN_PROGRAM = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

// Holder data always comes from mainnet; attestations go to SAS_CLUSTER.
export const mainnetRpc = createSolanaRpc(SOLANA_RPC_URL);
export const sasRpc = createSolanaRpc(SAS_RPC_URL);
export const sasRpcSubscriptions = createSolanaRpcSubscriptions(SAS_RPC_WS_URL);

export type MintInfo = {
  tokenProgram: Address;
  decimals: number;
  supplyRaw: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
};

const MINT_BASE_LEN = 82;
const addressDecoder = getAddressDecoder();
const base64Encoder = getBase64Encoder();

export const isValidSolanaAddress = (s: string): boolean => isAddress(s);

/** Base64 RPC payload to bytes. */
export const decodeBase64 = (b64: string): Uint8Array => new Uint8Array(base64Encoder.encode(b64));

/** Retries 429 and 5xx with exponential backoff; public RPC rate limits per method. */
export async function withRpcRetry<T>(label: string, fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const status = isSolanaError(e, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) ? e.context.statusCode : 0;
      const retryable = status === 429 || status >= 500;
      if (!retryable || i >= attempts - 1) throw e;
      const delay = 1000 * 2 ** i;
      console.warn(JSON.stringify({ msg: 'rpc retry', label, status, attempt: i + 1, delayMs: delay }));
      await sleep(delay);
    }
  }
}

