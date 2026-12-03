import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import { SSR_SHARED_SECRET } from '../config/main-config.ts';

const secret = SSR_SHARED_SECRET ? Buffer.from(SSR_SHARED_SECRET) : null;

const fromTrustedSsr = (req: FastifyRequest): string | null => {
  if (!secret) return null;
  const key = req.headers['x-ssr-key'];
  const ip = req.headers['x-client-ip'];
  if (typeof key !== 'string' || typeof ip !== 'string' || !isIP(ip)) return null;
  const given = Buffer.from(key);
  return given.length === secret.length && timingSafeEqual(given, secret) ? ip : null;
};

// One IPv6 holder controls a whole /64, so limits key on the prefix, not the address.
export const ipBucket = (ip: string): string => {
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  if (isIP(ip) !== 6) return ip;
  const [head, tail = ''] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = ip.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h;
  return `${full.slice(0, 4).join(':')}::/64`;
};

/** Rate-limit key: the visitor behind our own web server's SSR, else the connecting IP, bucketed by /64. */
export const clientKey = (req: FastifyRequest): string => ipBucket(fromTrustedSsr(req) ?? req.ip);
