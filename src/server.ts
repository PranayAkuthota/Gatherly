import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfigFromEnv } from './config.js';
import { createPrismaClient } from './db/client.js';
import { consoleLogger } from './lib/logger.js';

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export interface ShutdownServer {
  close(callback?: (err?: Error) => void): unknown;
  closeIdleConnections?: () => void;
}

export interface ShutdownDatabase {
  $disconnect(): Promise<void>;
}

export interface ShutdownDependencies {
  readonly server: ShutdownServer;
  readonly db: ShutdownDatabase;
  readonly timeoutMs?: number;
  readonly exit?: (code: number) => void;
  readonly log?: (message: string) => void;
  readonly logError?: (message: string) => void;
}

/**
 * Builds an idempotent graceful-shutdown handler that stops new connections,
 * closes idle keep-alive sockets, drains active requests before disconnecting the DB,
 * and falls back to forced exit after a timeout without premature DB disconnect.
 */
export function createShutdownHandler(deps: ShutdownDependencies): (signal: string) => Promise<void> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  const log = deps.log ?? ((message: string) => console.log(message));
  const logError = deps.logError ?? ((message: string) => console.error(message));

  let closing = false;

  return async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;

    log(`Received ${signal}, shutting down...`);

    await new Promise<void>((resolve) => {
      let settled = false;

      const forceExitTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        logError('Graceful shutdown timed out; forcing exit.');
        exit(1);
        resolve();
      }, timeoutMs);
      forceExitTimer.unref?.();

      deps.server.close((closeErr?: Error) => {
        void (async () => {
          let disconnectFailed = false;
          if (closeErr !== undefined) {
            logError(`Error closing HTTP server: ${closeErr.message}`);
          }

          try {
            await deps.db.$disconnect();
          } catch (err) {
            disconnectFailed = true;
            logError(
              `Error disconnecting database: ${err instanceof Error ? err.message : 'Unknown error.'}`,
            );
          } finally {
            clearTimeout(forceExitTimer);
            if (!settled) {
              settled = true;
              exit(closeErr !== undefined || disconnectFailed ? 1 : 0);
              resolve();
            }
          }
        })();
      });

      deps.server.closeIdleConnections?.();
    });
  };
}

function isDirectEntrypoint(): boolean {
  const entryArg = process.argv[1];
  if (entryArg === undefined || entryArg.trim() === '') {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(entryArg));
  } catch {
    return false;
  }
}

export async function main(): Promise<void> {
  const config = loadConfigFromEnv(process.env);
  const db = createPrismaClient(config.databaseUrl);
  const app = createApp(config.app, { db, logger: consoleLogger });

  const server = app.listen(config.port, () => {
    console.log(`Gatherly API listening on port ${config.port}`);
  });

  const shutdown = createShutdownHandler({ server, db });
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

if (isDirectEntrypoint()) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'Fatal startup error.');
    process.exit(1);
  });
}
