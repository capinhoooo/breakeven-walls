import { LIVE_TAPE_MAX_MSGS_PER_DAY, LIVE_TAPE_MINTS } from '../config/main-config.ts';
import { CoinGeckoStream, type CgStreamMessage } from '../lib/coingecko/ws.ts';
import { prismaQuery } from '../lib/prisma.ts';
import { tokenPools } from '../lib/coingecko/onchain.ts';
import { computePositions } from '../lib/walls/positions.ts';
import { clearTapes, ingest, loadTape } from '../lib/walls/liveTape.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';

// Docs: https://docs.coingecko.com/websocket/onchaintrade (G2, 0.1 credit per message, 100 pools per socket).
// ty, to and pu are relative to the pool's base token, so only pools where our token is the base are streamed.

const POOLS_PER_MINT = 3;

let stream: CoinGeckoStream | null = null;
let poolToMint = new Map<string, string>();
let day = '';
let count = 0;
let paused = false;
let resumeTimer: ReturnType<typeof setTimeout> | null = null;
export const liveTapeStats = { messages: 0, invalid: 0, events: 0, paused: false, pools: 0 };

