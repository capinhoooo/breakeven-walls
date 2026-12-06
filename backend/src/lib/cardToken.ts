import { createHmac, timingSafeEqual } from 'node:crypto';
import { JWT_SECRET } from '../config/main-config.ts';

// Personal cards cost CoinGecko credits per wallet, so their URL carries a short-lived MAC that only
// the signature-verified blink step issues.
const TTL_SEC = 3600;

const mac = (mint: string, address: string, exp: number) =>
  createHmac('sha256', JWT_SECRET).update(`you-card|${mint}|${address}|${exp}`).digest('base64url');

export function issueCardToken(mint: string, address: string): { exp: number; t: string } {
  const exp = Math.floor(Date.now() / 1000) + TTL_SEC;
  return { exp, t: mac(mint, address, exp) };
}

export function verifyCardToken(mint: string, address: string, exp: unknown, t: unknown): boolean {
  const e = Number(exp);
  if (!Number.isSafeInteger(e) || e < Date.now() / 1000 || e > Date.now() / 1000 + TTL_SEC + 60) return false;
  if (typeof t !== 'string' || t.length > 64) return false;
  const a = Buffer.from(mac(mint, address, e));
  const b = Buffer.from(t);
  return a.length === b.length && timingSafeEqual(a, b);
}
