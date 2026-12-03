import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { prismaQuery } from '../prisma.ts';
import { API_TIER, COINGECKO_API_KEY, COINGECKO_BASE_URL, COINGECKO_MAX_RPM, CREDIT_FLOOR, USER_DAILY_CALLS } from '../../config/main-config.ts';
import { sleep } from '../../utils/miscUtils.ts';

// Docs: https://docs.coingecko.com/reference/authentication (header x-cg-pro-api-key, 1 credit per 200 response)

export type Params = Record<string, string | number | boolean | undefined | null>;

export interface CgResponse<T> {
  body: T;
  sha256: string;
  fetchedAt: Date;
  cached: boolean;
  path: string;
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    public status: number,
    public path: string
  ) {
    super(message);
  }
}

const sha256Hex = (s: string): string => createHash('sha256').update(s).digest('hex');

const buildQuery = (params: Params): string => {
  const entries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [k, String(v)] as [string, string])
    .sort(([a], [b]) => a.localeCompare(b));
  return new URLSearchParams(entries).toString();
};

