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

const adapter = new PrismaPg({
  connectionString,
  ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}),
});

export const prismaQuery = new PrismaClient({ adapter });
