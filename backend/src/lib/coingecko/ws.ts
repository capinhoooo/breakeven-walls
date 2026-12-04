import { COINGECKO_API_KEY } from '../../config/main-config.ts';

// Docs: https://docs.coingecko.com/websocket/index.md
// Server pings every 10 s and drops the socket after 20 s without a pong; Bun's client pongs automatically.

const WS_URL = 'wss://stream.coingecko.com/v1';
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_CAP_MS = 60_000;
// Two missed server pings plus slack; anything quieter means a half-open socket.
const STALE_AFTER_MS = 45_000;
const WATCHDOG_EVERY_MS = 10_000;
const STOP_TIMEOUT_MS = 3_000;

export type CgStreamMessage = Record<string, unknown>;

export interface CgStreamOptions {
  channel: string;
  /** Sent as a message after the subscription is confirmed. */
  filter?: Record<string, unknown>;
  /** Action for the filter message: set_filter (G4) or set_pools / set_tokens (G1 to G3, G5). */
  filterAction?: string;
  onMessage: (msg: CgStreamMessage) => void;
  /** Log prefix. */
  label?: string;
}

