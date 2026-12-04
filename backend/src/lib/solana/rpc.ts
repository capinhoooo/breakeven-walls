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

