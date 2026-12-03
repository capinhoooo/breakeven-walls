import type { FastifyReply } from 'fastify';
import { prismaQuery } from '../lib/prisma.ts';
import { NODE_ENV } from '../config/main-config.ts';

// Error internals go to clients only when development mode is set explicitly, never by default.
const EXPOSE_DETAILS = NODE_ENV === 'development' && process.env.NODE_ENV === 'development';

interface ErrorContext {
  [key: string]: unknown;
}

interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: string;
    stack?: string;
  };
  data: null;
  timestamp?: string;
}

