import { PRODUCTION_BCRYPT_COST } from '../config.js';
import { createPrismaClient } from '../db/client.js';
import { seedAdmin } from '../modules/auth/seedAdmin.js';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim() ?? '';
  if (databaseUrl.length === 0) {
    throw new Error('DATABASE_URL is required to run the admin seed script.');
  }

  const db = createPrismaClient(databaseUrl);
  try {
    const result = await seedAdmin(db, process.env, PRODUCTION_BCRYPT_COST);
    console.log(result.message);
  } finally {
    await db.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Admin seed failed.');
  process.exit(1);
});
