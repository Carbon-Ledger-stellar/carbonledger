import { Logger } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

/**
 * Graceful shutdown coordinator for the HTTP application.
 *
 * Goal (issue #1695): when the process receives SIGTERM (Kubernetes pod
 * termination, docker stop, rolling deploy), we must
 *   1. stop accepting new requests (load balancers stop routing to us as soon
 *      as /health/ready reports 503),
 *   2. let in-flight requests finish — bounded by a drain timeout (30 s),
 *   3. only then run the Nest teardown sequence, which disconnects Prisma,
 *      closes Redis and BullMQ workers.
 *
 * The ordering matters: Nest's built-in `enableShutdownHooks()` listener calls
 * `onModuleDestroy` (Prisma `$disconnect()`) *before* it closes the HTTP
 * server, so requests still being served would crash with connection errors.
 * main.ts therefore keeps `enableShutdownHooks()` enabled (so lifecycle hooks
 * like `onApplicationShutdown` fire on `app.close()`) but takes over the
 * process signal listeners so drain happens first.
 */

const DEFAULT_DRAIN_TIMEOUT_MS = 30_000;

export interface GracefulShutdownOptions {
  /** Max time to wait for in-flight requests before closing sockets. */
  drainTimeoutMs?: number;
  /** Injection point for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injection point for tests (defaults to Date.now). */
  now?: () => number;
}

export interface GracefulShutdownController {
  /** Express middleware that tracks in-flight requests. */
  middleware(req: Request, res: Response, next: NextFunction): void;
  /** True once a shutdown signal has been received (readiness probe gate). */
  isShuttingDown(): boolean;
  /** Number of requests currently being served. */
  get inFlightCount(): number;
  /** Drain HTTP traffic, then close the app (lifecycle hooks run here). */
  shutdownGracefully(signal: string): Promise<void>;
}

interface HttpLikeServer {
  close(cb?: () => void): unknown;
  closeIdleConnections?(): void;
  closeAllConnections?(): void;
}

export function createGracefulShutdownController(
  app: { getHttpServer(): unknown; close(signal?: string): Promise<void> },
  options: GracefulShutdownOptions = {},
): GracefulShutdownController {
  const drainTimeoutMs = options.drainTimeoutMs ?? parseDrainTimeout();
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const logger = new Logger('GracefulShutdown');

  let shuttingDown = false;
  let inFlight = 0;

  return {
    middleware(_req: Request, res: Response, next: NextFunction) {
      // Ask clients not to reuse the keep-alive socket for another request
      // once we are draining; the current response still completes normally.
      if (shuttingDown) res.setHeader('Connection', 'close');
      inFlight++;
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          inFlight--;
        }
      };
      res.once('finish', done);
      res.once('close', done);
      next();
    },

    isShuttingDown() {
      return shuttingDown;
    },

    get inFlightCount() {
      return inFlight;
    },

    async shutdownGracefully(signal: string) {
      if (shuttingDown) return;
      shuttingDown = true;

      // Hard stop just before the container's grace period ends, in case
      // Nest teardown itself hangs (e.g. an unresponsive external client).
      const hardStop = setTimeout(() => {
        logger.error('Shutdown exceeded the grace window — exiting');
        process.exit(1);
      }, drainTimeoutMs + 2_000);
      hardStop.unref?.();

      const server = app.getHttpServer() as HttpLikeServer | undefined;

      logger.warn(
        `Received ${signal} — draining in-flight requests for up to ${drainTimeoutMs} ms`,
      );

      // Stop accepting new connections. Existing sockets keep serving the
      // requests already accepted, which is exactly what "drain" requires.
      server?.close(() => logger.log('HTTP server closed'));
      // Idle keep-alive sockets would block close(); ask them to go away.
      server?.closeIdleConnections?.();

      const deadline = now() + drainTimeoutMs;
      while (inFlight > 0 && now() < deadline) {
        await sleep(100);
      }

      if (inFlight > 0) {
        logger.warn(
          `Drain deadline reached with ${inFlight} request(s) still outstanding — closing sockets`,
        );
        server?.closeAllConnections?.();
      } else {
        logger.log('All in-flight requests completed');
      }

      try {
        // Runs Nest lifecycle teardown: onModuleDestroy (Prisma $disconnect,
        // Redis quit), then onApplicationShutdown (BullMQ worker close), then
        // closes the HTTP server.
        await app.close(signal);
        logger.log('Shutdown complete');
        process.exitCode = 0;
      } catch (err) {
        logger.error(`Error during shutdown: ${(err as Error)?.stack ?? err}`);
        process.exitCode = 1;
      } finally {
        clearTimeout(hardStop);
      }
    },
  };
}

function parseDrainTimeout(): number {
  const raw = process.env.SHUTDOWN_DRAIN_TIMEOUT_MS;
  const parsed = raw ? parseInt(raw, 10) : DEFAULT_DRAIN_TIMEOUT_MS;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DRAIN_TIMEOUT_MS;
}

/**
 * Replace any previously registered SIGTERM/SIGINT listeners (including the
 * one Nest registers via enableShutdownHooks()) with a handler that drains
 * HTTP traffic before starting Nest teardown.
 */
export function takeOverShutdownSignals(onSignal: (signal: string) => void): void {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    for (const listener of process.listeners(signal)) {
      process.removeListener(signal, listener);
    }
    process.once(signal, () => {
      void onSignal(signal);
    });
  }
}
