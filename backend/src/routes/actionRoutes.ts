import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { address as toAddress, getBase58Encoder, getPublicKeyFromAddress, signatureBytes, verifySignature } from '@solana/kit';
import { JWT_SECRET, PUBLIC_API_URL, PUBLIC_WEB_URL } from '../config/main-config.ts';
import { prismaQuery } from '../lib/prisma.ts';
import { latestSnapshot } from '../lib/walls/snapshot.ts';
import { walletBasis } from '../lib/walls/walletBasis.ts';
import { issueCardToken } from '../lib/cardToken.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';

// Solana Actions (blinks), spec: https://solana.com/docs/advanced/actions
// Gasless flow: GET metadata -> POST returns a sign-message request -> callback verifies the
// signature and answers with a "completed" action whose icon is the wallet's own walls card.

const ACTION_VERSION = '2.4';
const MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const SIGN_TTL_MS = 10 * 60_000;
const STATEMENT = 'Show my break-even on this token\'s walls. This signature costs nothing and approves no transaction.';

// From @solana/actions ACTIONS_CORS_HEADERS_MIDDLEWARE: origin * only on Action routes and actions.json.
const ACTIONS_CORS = {
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Content-Encoding', 'Accept-Encoding', 'X-Accept-Action-Version', 'X-Accept-Blockchain-Ids'],
  exposedHeaders: ['X-Action-Version', 'X-Blockchain-Ids'],
};
// Action bodies are tiny; a small limit also bounds the base58 decoder's quadratic cost.
const routeConfig = (max: number) => ({ bodyLimit: 4096, config: { cors: ACTIONS_CORS, rateLimit: { max, timeWindow: '1 minute' } } });
// A base58 Ed25519 signature is 87 or 88 characters.
const MAX_SIG_LEN = 88;

interface SignMessageData {
  domain: string;
  address: string;
  statement: string;
  nonce: string;
  issuedAt: string;
  chainId?: string;
}

type MintParams = { Params: { mint: string } };
type VerifyBody = { account?: unknown; signature?: unknown; data?: unknown; state?: unknown };

const apiDomain = new URL(PUBLIC_API_URL).host;

const send = (reply: FastifyReply, code: number, body: unknown) =>
  reply.code(code).header('X-Action-Version', ACTION_VERSION).header('X-Blockchain-Ids', MAINNET).send(body);

// Action errors use ActionError { message }, not the API envelope, so blink clients can show them.
const fail = (reply: FastifyReply, code: number, message: string) => send(reply, code, { message });

/** Text both sides sign, per the spec's createSignMessageText template. */
export function signMessageText(d: SignMessageData): string {
  const fields = [...(d.chainId ? [`Chain ID: ${d.chainId}`] : []), `Nonce: ${d.nonce}`, `Issued At: ${d.issuedAt}`];
  return `${d.domain} wants you to sign a message with your account:\n${d.address}\n\n${d.statement}\n\n${fields.join('\n')}`;
}

// The MAC binds the request to this server and this mint, so no nonce store is needed.
const mac = (mint: string, d: SignMessageData) =>
  createHmac('sha256', JWT_SECRET).update(`walls-action|${mint}|${signMessageText(d)}`).digest('base64url');

const macOk = (expected: string, got: string): boolean => {
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
};

const parseData = (raw: unknown): SignMessageData | null => {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === 'string' && (o[k] as string).length <= 512 ? (o[k] as string) : null);
  const [domain, address, statement, nonce, issuedAt] = ['domain', 'address', 'statement', 'nonce', 'issuedAt'].map(str);
  if (!domain || !address || !statement || !nonce || !issuedAt) return null;
  const chainId = o.chainId === undefined ? undefined : str('chainId') ?? undefined;
  return { domain, address, statement, nonce, issuedAt, chainId };
};

async function verifyWalletSignature(addr: string, text: string, sigB58: string): Promise<boolean> {
  try {
    const sig = getBase58Encoder().encode(sigB58);
    if (sig.length !== 64) return false;
    const key = await getPublicKeyFromAddress(toAddress(addr));
    return await verifySignature(key, signatureBytes(sig), new TextEncoder().encode(text));
  } catch {
    return false;
  }
}

const tokenLabel = (t: { symbol: string | null; name: string | null; mint: string }) =>
  t.symbol ? `$${t.symbol}` : t.name ?? `${t.mint.slice(0, 4)}...${t.mint.slice(-4)}`;

// The CORS plugin's wildcard OPTIONS route ignores route config, so preflights need their own routes.
const preflight = routeConfig(120);
const noContent = async (_req: FastifyRequest, reply: FastifyReply) => reply.code(204).send();

export const actionRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.options('/walls/*', preflight, noContent);

  app.get('/walls/:mint', routeConfig(120), async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
    const { mint } = req.params;
    if (!isSolanaAddress(mint)) return fail(reply, 400, 'Invalid token address');
    const token = await prismaQuery.token.findUnique({ where: { mint }, select: { mint: true, symbol: true, name: true } });
    if (!token) return fail(reply, 404, 'This token has no walls yet');
    const snap = await latestSnapshot(mint);
    const base = `${PUBLIC_API_URL}/api/actions/walls/${mint}`;
    return send(reply, 200, {
      type: 'action',
      icon: `${PUBLIC_API_URL}/og/token/${mint}.png`,
      title: `${tokenLabel(token)} break-even walls`,
      description: snap
        ? 'Where holders get their money back, rebuilt from every trade since launch. Sign a free message to see where your own break-even sits. On-chain data provided by GeckoTerminal.'
        : 'Walls are not computed for this token yet. On-chain data provided by GeckoTerminal.',
      label: 'Show my break-even',
      disabled: !snap,
      links: {
        actions: [
          { type: 'message', label: 'Show my break-even', href: `${base}/sign` },
          { type: 'external-link', label: 'Open full walls', href: `${base}/open` },
        ],
      },
    });
  });

  app.post('/walls/:mint/sign', routeConfig(30), async (req: FastifyRequest<MintParams & { Body: { account?: unknown } }>, reply: FastifyReply) => {
    const { mint } = req.params;
    const account = req.body?.account;
    if (!isSolanaAddress(mint)) return fail(reply, 400, 'Invalid token address');
    if (typeof account !== 'string' || !isSolanaAddress(account)) return fail(reply, 400, 'Invalid account');
    const data: SignMessageData = {
      domain: apiDomain,
      address: account,
      statement: STATEMENT,
      nonce: randomBytes(12).toString('hex'),
      issuedAt: new Date().toISOString(),
      chainId: MAINNET,
    };
    return send(reply, 200, {
      type: 'message',
      data,
      state: mac(mint, data),
      links: { next: { type: 'post', href: `${PUBLIC_API_URL}/api/actions/walls/${mint}/verify` } },
    });
  });

  app.post('/walls/:mint/verify', routeConfig(30), async (req: FastifyRequest<MintParams & { Body: VerifyBody }>, reply: FastifyReply) => {
    const { mint } = req.params;
    const body = req.body ?? {};
    if (!isSolanaAddress(mint)) return fail(reply, 400, 'Invalid token address');
    const data = parseData(body.data);
    if (!data || typeof body.signature !== 'string' || typeof body.state !== 'string' || typeof body.account !== 'string') {
      return fail(reply, 400, 'Missing signature data');
    }
    if (body.signature.length > MAX_SIG_LEN || body.state.length > 64) return fail(reply, 400, 'Invalid signature');
    if (!macOk(mac(mint, data), body.state)) return fail(reply, 401, 'This request was not issued by Break-Even Walls');
    if (data.address !== body.account || !isSolanaAddress(data.address)) return fail(reply, 401, 'Signed address does not match the account');
    const age = Date.now() - Date.parse(data.issuedAt);
    if (!(age >= -60_000 && age <= SIGN_TTL_MS)) return fail(reply, 401, 'Signature request expired, try again');
    if (!(await verifyWalletSignature(data.address, signMessageText(data), body.signature))) return fail(reply, 401, 'Signature does not verify');

    const token = await prismaQuery.token.findUnique({ where: { mint }, select: { mint: true, symbol: true, name: true } });
    if (!token) return fail(reply, 404, 'This token has no walls yet');
    try {
      const b = await walletBasis(data.address, mint, { walletTrades: true });
      if (b.basis === null) {
        return send(reply, 200, {
          type: 'completed',
          icon: `${PUBLIC_API_URL}/og/token/${mint}.png`,
          title: `${tokenLabel(token)} break-even walls`,
          description: 'No buys of this token were found for your wallet, so there is no break-even to place.',
          label: 'No position found',
        });
      }
      const where = b.price ? (b.basis > b.price ? 'underwater' : 'in profit') : null;
      const deeper = b.deeperPct !== null ? ` ${b.deeperPct.toFixed(1)}% of covered supply has a higher break-even than yours.` : '';
      return send(reply, 200, {
        type: 'completed',
        icon: (() => {
          const { exp, t } = issueCardToken(mint, data.address);
          return `${PUBLIC_API_URL}/og/token/${mint}/you/${data.address}.png?exp=${exp}&t=${t}`;
        })(),
        title: `Your break-even on ${tokenLabel(token)}`,
        description: `Break-even $${b.basis.toPrecision(4)}${where ? `, ${where}` : ''}.${deeper} Basis: ${b.basisSource === 'reconstruction-avg-cost' ? 'our reconstruction (average cost)' : b.basisSource === 'wallet-trades-avg-cost' ? 'your own trades (average cost, sells included)' : 'CoinGecko average buy price'}. On-chain data provided by GeckoTerminal.`,
        label: 'Done',
      });
    } catch {
      return fail(reply, 502, 'Could not load your position right now');
    }
  });

  app.post('/walls/:mint/open', routeConfig(60), async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
    const { mint } = req.params;
    if (!isSolanaAddress(mint)) return fail(reply, 400, 'Invalid token address');
    return send(reply, 200, { type: 'external-link', externalLink: `${PUBLIC_WEB_URL}/token/${mint}` });
  });

  done();
};

/** actions.json at the domain root; idempotent rule so blink clients detect the API paths directly. */
export const actionsJsonRoute: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.options('/actions.json', preflight, noContent);
  app.get('/actions.json', routeConfig(120), async (_req, reply) =>
    reply.send({ rules: [{ pathPattern: '/api/actions/**', apiPath: '/api/actions/**' }] })
  );
  done();
};
