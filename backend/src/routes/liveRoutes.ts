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

export const liveRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.get('/', async (_req, reply) =>
    reply.send({ success: true, error: null, data: { mints: tapeMints(), breakevenBand: BREAKEVEN_BAND, stream: liveTapeStats } })
  );

  app.get('/:mint', async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
    const { mint } = req.params;
    if (!isSolanaAddress(mint)) return handleError(reply, 400, 'Invalid mint address', 'INVALID_MINT');
    const snap = tapeSnapshot(mint);
    if (!snap) return handleNotFoundError(reply, 'Live tape for this token');
    return reply.send({ success: true, error: null, data: { mint, breakevenBand: BREAKEVEN_BAND, ...snap } });
  });

  // Server-sent events: one "trade" event per live trade, classified against the seller's basis.
  app.get('/:mint/stream', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
    const { mint } = req.params;
    if (!isSolanaAddress(mint)) return handleError(reply, 400, 'Invalid mint address', 'INVALID_MINT');
    if (!tapeSnapshot(mint)) return handleNotFoundError(reply, 'Live tape for this token');
    if (clients >= MAX_CLIENTS) return handleError(reply, 503, 'Too many live viewers, try again shortly', 'LIVE_FULL');
    const ip = clientKey(req);
    if ((perIp.get(ip) ?? 0) >= MAX_PER_IP) return handleError(reply, 429, 'Too many open live streams from this address', 'LIVE_PER_IP');

    clients++;
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...(reply.getHeader('access-control-allow-origin') ? { 'Access-Control-Allow-Origin': String(reply.getHeader('access-control-allow-origin')) } : {}),
    });
    res.write('retry: 5000\n\n');
    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clients--;
      const n = (perIp.get(ip) ?? 1) - 1;
      if (n > 0) perIp.set(ip, n);
      else perIp.delete(ip);
      clearInterval(beat);
      clearTimeout(expire);
      tapeBus.off(mint, onEvent);
    };
    const send = (chunk: string) => {
      if (res.writableLength > MAX_BUFFERED) return void res.destroy();
      res.write(chunk);
    };
    const onEvent = (ev: TapeEvent) => send(`event: trade\ndata: ${JSON.stringify(ev)}\n\n`);
    const beat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
    const expire = setTimeout(() => res.end(), MAX_STREAM_MS);
    tapeBus.on(mint, onEvent);
    res.on('close', cleanup);
  });

  done();
};
