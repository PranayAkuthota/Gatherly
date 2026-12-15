import http from 'node:http';
import express from 'express';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createShutdownHandler,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  type ShutdownDatabase,
  type ShutdownServer,
} from '../../src/server.js';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function sendHttpRequest(
  port: number,
  path: string,
  agent?: http.Agent,
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'GET',
        ...(agent !== undefined ? { agent } : { headers: { Connection: 'close' } }),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('createShutdownHandler', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('stops new connections, closes idle sockets, drains active requests, then disconnects DB and exits 0', async () => {
    const events: string[] = [];
    let closeCallback: ((err?: Error) => void) | undefined;

    const server: ShutdownServer = {
      close(cb) {
        events.push('server.close');
        closeCallback = cb;
      },
      closeIdleConnections() {
        events.push('server.closeIdleConnections');
      },
    };
    const db: ShutdownDatabase = {
      async $disconnect() {
        events.push('db.$disconnect');
      },
    };
    const exit = vi.fn((code: number) => {
      events.push(`exit:${code}`);
    });
    const log = vi.fn();

    const shutdown = createShutdownHandler({ server, db, exit, log });
    const pending = shutdown('SIGTERM');

    // Immediately initiates close and closes idle sockets without prematurely disconnecting DB.
    expect(events).toEqual(['server.close', 'server.closeIdleConnections']);
    expect(exit).not.toHaveBeenCalled();

    // Simulate active requests finishing and server closing.
    closeCallback!();
    await pending;

    expect(events).toEqual([
      'server.close',
      'server.closeIdleConnections',
      'db.$disconnect',
      'exit:0',
    ]);
    expect(log).toHaveBeenCalledWith('Received SIGTERM, shutting down...');
  });

  it('ignores duplicate SIGINT/SIGTERM signals using the closing guard', async () => {
    let closeCallback: ((err?: Error) => void) | undefined;
    const close = vi.fn((cb?: (err?: Error) => void) => {
      closeCallback = cb;
    });
    const closeIdleConnections = vi.fn();
    const $disconnect = vi.fn(async () => {});
    const exit = vi.fn();

    const shutdown = createShutdownHandler({
      server: { close, closeIdleConnections },
      db: { $disconnect },
      exit,
      log: vi.fn(),
    });

    const p1 = shutdown('SIGTERM');
    const p2 = shutdown('SIGINT');
    const p3 = shutdown('SIGTERM');

    expect(close).toHaveBeenCalledTimes(1);
    expect(closeIdleConnections).toHaveBeenCalledTimes(1);

    closeCallback!();
    await Promise.all([p1, p2, p3]);

    expect($disconnect).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('arms a 10-second forced-exit fallback with .unref() and exits 1 without disconnecting DB prematurely', async () => {
    vi.useFakeTimers();

    const unrefSpy = vi.spyOn(globalThis, 'setTimeout');
    const server: ShutdownServer = {
      close: vi.fn(), // intentionally never invokes callback
      closeIdleConnections: vi.fn(),
    };
    const $disconnect = vi.fn(async () => {});
    const exit = vi.fn();
    const logError = vi.fn();

    const shutdown = createShutdownHandler({
      server,
      db: { $disconnect },
      exit,
      log: vi.fn(),
      logError,
    });

    const pending = shutdown('SIGINT');

    expect(DEFAULT_SHUTDOWN_TIMEOUT_MS).toBe(10_000);
    expect(unrefSpy).toHaveBeenCalledWith(expect.any(Function), 10_000);

    const timerHandle = unrefSpy.mock.results[0]?.value as { unref?: unknown } | undefined;
    expect(timerHandle).toBeDefined();

    await vi.advanceTimersByTimeAsync(9_999);
    expect(exit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await pending;

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect($disconnect).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith('Graceful shutdown timed out; forcing exit.');
  });

  it('calls .unref() directly on the timeout handle when supported', async () => {
    const fakeUnref = vi.fn();
    const originalSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: (...args: unknown[]) => void, ms?: number) => {
      const realTimer = originalSetTimeout(fn, ms);
      return Object.assign(realTimer, { unref: fakeUnref });
    }) as unknown as typeof setTimeout);

    let closeCallback: ((err?: Error) => void) | undefined;
    const shutdown = createShutdownHandler({
      server: {
        close(cb) {
          closeCallback = cb;
        },
      },
      db: { async $disconnect() {} },
      exit: vi.fn(),
      log: vi.fn(),
    });

    const p = shutdown('SIGTERM');
    expect(fakeUnref).toHaveBeenCalledTimes(1);
    closeCallback!();
    await p;
  });

  it('works when server.closeIdleConnections is undefined', async () => {
    let closeCallback: ((err?: Error) => void) | undefined;
    const server: ShutdownServer = {
      close(cb) {
        closeCallback = cb;
      },
    };
    const $disconnect = vi.fn(async () => {});
    const exit = vi.fn();

    const shutdown = createShutdownHandler({
      server,
      db: { $disconnect },
      exit,
      log: vi.fn(),
    });

    const pending = shutdown('SIGTERM');
    closeCallback!();
    await pending;

    expect($disconnect).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('exits with code 1 when server.close or db.$disconnect fails', async () => {
    // Case A: server.close reports error, DB still disconnects before exit(1)
    const closeErrDisconnect = vi.fn(async () => {});
    const closeErrExit = vi.fn();
    const closeErrLog = vi.fn();
    const shutdownCloseErr = createShutdownHandler({
      server: {
        close(cb) {
          cb?.(new Error('close failure'));
        },
      },
      db: { $disconnect: closeErrDisconnect },
      exit: closeErrExit,
      log: vi.fn(),
      logError: closeErrLog,
    });
    await shutdownCloseErr('SIGTERM');
    expect(closeErrDisconnect).toHaveBeenCalledTimes(1);
    expect(closeErrExit).toHaveBeenCalledWith(1);
    expect(closeErrLog).toHaveBeenCalled();

    // Case B: db.$disconnect rejects -> exits 1 cleanly instead of 0
    const dbErrExit = vi.fn();
    const dbErrLog = vi.fn();
    const shutdownDbErr = createShutdownHandler({
      server: {
        close(cb) {
          cb?.();
        },
      },
      db: {
        async $disconnect() {
          throw new Error('disconnect failure');
        },
      },
      exit: dbErrExit,
      log: vi.fn(),
      logError: dbErrLog,
    });
    await shutdownDbErr('SIGINT');
    expect(dbErrExit).toHaveBeenCalledWith(1);
    expect(dbErrLog).toHaveBeenCalled();
  });

  it('completes active HTTP request before disconnecting DB while closing idle keep-alive sockets promptly', async () => {
    const app = express();
    const slowEntered = createDeferred<void>();
    const releaseSlow = createDeferred<void>();

    app.get('/idle', (_req, res) => {
      res.status(200).json({ status: 'idle-ok' });
    });

    app.get('/slow', async (_req, res) => {
      slowEntered.resolve();
      await releaseSlow.promise;
      res.status(200).json({ status: 'slow-ok' });
    });

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    // Ensure idle keep-alive would have stalled shutdown without closeIdleConnections()
    server.keepAliveTimeout = 60_000;
    const keepAliveAgent = new http.Agent({ keepAlive: true });

    try {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        throw new Error('Expected numeric server port.');
      }

      // Open an idle keep-alive connection and leave it lingering.
      const idleRes = await sendHttpRequest(address.port, '/idle', keepAliveAgent);
      expect(idleRes.statusCode).toBe(200);

      // Start an active in-flight request that pauses inside the handler.
      const slowResPromise = sendHttpRequest(address.port, '/slow');
      await slowEntered.promise;

      const $disconnect = vi.fn(async () => {});
      const exit = vi.fn();
      const shutdown = createShutdownHandler({
        server,
        db: { $disconnect },
        exit,
        log: vi.fn(),
        logError: vi.fn(),
      });

      const shutdownPromise = shutdown('SIGTERM');

      // New connections must no longer be accepted and DB must still remain connected while /slow is active.
      expect(server.listening).toBe(false);
      await Promise.resolve();
      expect($disconnect).not.toHaveBeenCalled();
      expect(exit).not.toHaveBeenCalled();

      // Release the active request and confirm both client response and clean shutdown finish promptly.
      releaseSlow.resolve();
      const slowRes = await slowResPromise;
      expect(slowRes.statusCode).toBe(200);
      expect(JSON.parse(slowRes.body)).toEqual({ status: 'slow-ok' });

      await shutdownPromise;
      expect($disconnect).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      keepAliveAgent.destroy();
      server.closeAllConnections?.();
      if (server.listening) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });
});
