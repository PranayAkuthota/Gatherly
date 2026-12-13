import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Creates a Prisma client bound to the PostgreSQL database at `databaseUrl`.
 *
 * The caller owns the returned client: it must be injected where needed and disconnected by its owner.
 * This module reads no environment variables and holds no module-level instance, so every caller
 * (application entry point, test file, seed script) chooses its own database explicitly.
 */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  if (databaseUrl.trim() === '') {
    // Never echo the value: it may contain credentials.
    throw new Error('createPrismaClient requires a non-empty database URL.');
  }
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
}
