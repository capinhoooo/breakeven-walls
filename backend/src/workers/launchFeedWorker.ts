import cron from 'node-cron';
import { prismaQuery } from '../lib/prisma.ts';
import { CoinGeckoStream, type CgStreamMessage } from '../lib/coingecko/ws.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';
import { cleanText } from '../utils/miscUtils.ts';
import { CoinGeckoError } from '../lib/coingecko/client.ts';
import { tokenInfo } from '../lib/coingecko/onchain.ts';

// Docs: https://docs.coingecko.com/websocket/onchainnewtoken.md (G4, 0.1 credit per message)

export const LAUNCH_EVENT_TYPES = ['launchpad_new', 'launchpad_graduated', 'dex_new'] as const;
export type LaunchEventType = (typeof LAUNCH_EVENT_TYPES)[number];
const TYPE_SET = new Set<string>(LAUNCH_EVENT_TYPES);

const BATCH_SIZE = 100;
// Bounded so a long DB outage cannot exhaust memory; oldest events are dropped first.
const MAX_BUFFER = 10_000;
const MAX_TEXT = 128;

interface LaunchRow {
  type: LaunchEventType;
  mint: string;
  name: string | null;
  symbol: string | null;
  pool: string | null;
  fromPool: string | null;
  at: Date;
}

let stream: CoinGeckoStream | null = null;
let tasks: cron.ScheduledTask[] = [];
let buffer: LaunchRow[] = [];
let isFlushing = false;
const stats = { received: 0, invalid: 0, inserted: 0, dropped: 0, byType: {} as Record<string, number> };

const text = (v: unknown): string | null => cleanText(v, MAX_TEXT);
const addr = (v: unknown): string | null => (isSolanaAddress(v) ? v : null);

