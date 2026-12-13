import { createApp } from './app.js';
import { loadConfigFromEnv } from './config.js';
import { createPrismaClient } from './db/client.js';
import { consoleLogger } from './lib/logger.js';

async function main(): Promise<void> {
  const config = loadConfigFromEnv(process.env);
  const db = createPrismaClient(config.databaseUrl);
  const app = createApp(config.app, { db, logger: consoleLogger });

  const server = app.listen(config.port, () => {
    console.log(`Gatherly API listening on port ${config.port}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down...`);
    server.close(async () => {
      await db.$disconnect().catch(() => {});
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Fatal startup error.');
  process.exit(1);
});
