import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { BREAKEVEN_BAND, tapeBus, tapeMints, tapeSnapshot, type TapeEvent } from '../lib/walls/liveTape.ts';
import { liveTapeStats } from '../workers/liveTapeWorker.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';
import { handleError, handleNotFoundError } from '../utils/errorHandler.ts';
import { clientKey } from '../utils/clientKey.ts';

type MintParams = { Params: { mint: string } };

const MAX_CLIENTS = 200;
const MAX_PER_IP = 3;
// A reader this far behind is dropped instead of buffering without bound.
const MAX_BUFFERED = 1024 * 1024;
const HEARTBEAT_MS = 15_000;
// Streams end after this; EventSource reconnects on its own (retry: 5000), so idle tabs can't hold slots forever.
const MAX_STREAM_MS = 30 * 60_000;
let clients = 0;
const perIp = new Map<string, number>();

