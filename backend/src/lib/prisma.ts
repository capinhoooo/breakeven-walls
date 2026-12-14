import { PrismaClient } from '../../prisma/generated/client.js';
import { PrismaPg } from '@prisma/adapter-pg';

// Managed hosts like Aiven sign with their own CA: pin it (PEM, \n escapes allowed) rather than skip verification.
const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, '\n');
let connectionString = process.env.DATABASE_URL;
if (ca && connectionString) {
  const url = new URL(connectionString);
  url.searchParams.delete('sslmode'); // a URL sslmode would override the ssl object below
  connectionString = url.toString();
}

// Serverless hosts run many small instances against a connection-capped database (Aiven free: 20), so cap each pool.
const poolMax = Number(process.env.DATABASE_POOL_MAX) || 10;

const adapter = new PrismaPg({
  connectionString,
  max: poolMax,
  // Small pools release idle connections quickly so frozen instances don't hold slots for long.
  ...(poolMax <= 3 ? { idleTimeoutMillis: 5_000 } : {}),
  ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}),
});

export const prismaQuery = new PrismaClient({ adapter });
