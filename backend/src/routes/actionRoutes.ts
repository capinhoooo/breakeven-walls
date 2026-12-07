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

