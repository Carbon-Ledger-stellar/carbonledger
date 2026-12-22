import { EventEmitter } from 'events';

import {
  createGracefulShutdownController,
  takeOverShutdownSignals,
} from './graceful-shutdown';

function createFakeServer() {
  return {
    close: jest.fn(),
    closeIdleConnections: jest.fn(),
    closeAllConnections: jest.fn(),
  };
}

function createFakeRes() {
  const res = new EventEmitter() as EventEmitter & { setHeader: jest.Mock };
  res.setHeader = jest.fn();
  return res;
}

function createFakeApp(server: unknown) {
  return {
    getHttpServer: () => server,
    close: jest.fn().mockResolvedValue(undefined),
  };
}

/** Sleep that only advances when the test releases the gate. */
function createGatedController(app: ReturnType<typeof createFakeApp>) {
  const pending: Array<() => void> = [];
  const gate = () => new Promise<void>((resolve) => { pending.push(resolve); });
  return {
    release: () => pending.shift()?.(),
    controller: createGracefulShutdownController(app, {
      drainTimeoutMs: 30_000,
      now: () => 1_000,
      sleep: gate,
    }),
  };
}

/** Sleep that advances a deterministic clock, letting a drain timeout expire. */
function createDeadlineController(app: ReturnType<typeof createFakeApp>) {
  let clock = 1_000;
  return createGracefulShutdownController(app, {
    drainTimeoutMs: 300,
    now: () => clock,
    sleep: async () => { clock += 100; },
  });
}

describe('graceful shutdown controller', () => {
  it('tracks in-flight requests and releases them when the response finishes', () => {
    const app = createFakeApp(createFakeServer());
    const controller = createGatedController(app).controller;
    const res = createFakeRes();
    const next = jest.fn();

    controller.middleware({} as any, res as any, next);
    expect(next).toHaveBeenCalled();
    expect(controller.inFlightCount).toBe(1);

    res.emit('finish');
    expect(controller.inFlightCount).toBe(0);
  });

  it('asks draining clients not to reuse the connection', async () => {
    const app = createFakeApp(createFakeServer());
    const { controller, release } = createGatedController(app);
    const res = createFakeRes();

    const done = controller.shutdownGracefully('SIGTERM');
    controller.middleware({} as any, res as any, jest.fn());
    expect(res.setHeader).toHaveBeenCalledWith('Connection', 'close');

    res.emit('finish');
    release();
    await done;
  });

  it('drains the in-flight request before closing the app', async () => {
    const server = createFakeServer();
    const app = createFakeApp(server);
    const { controller, release } = createGatedController(app);
    const res = createFakeRes();
    controller.middleware({} as any, res as any, jest.fn());

    const shutdownPromise = controller.shutdownGracefully('SIGTERM');

    await Promise.resolve(); // shutdown has started and is waiting on the gate
    expect(server.close).toHaveBeenCalled();
    expect(server.closeIdleConnections).toHaveBeenCalled();
    expect(app.close).not.toHaveBeenCalled();

    res.emit('finish'); // request completes -> teardown may proceed
    release();
    await shutdownPromise;

    expect(app.close).toHaveBeenCalledWith('SIGTERM');
    expect(server.closeAllConnections).not.toHaveBeenCalled();
    expect(process.exitCode === 0 || process.exitCode === undefined).toBe(true);
  });

  it('reports shutting-down state so the readiness probe can fail fast', async () => {
    const app = createFakeApp(createFakeServer());
    const controller = createDeadlineController(app);
    expect(controller.isShuttingDown()).toBe(false);
    await controller.shutdownGracefully('SIGTERM');
    expect(controller.isShuttingDown()).toBe(true);
  });

  it('force-closes sockets when the drain deadline is exceeded', async () => {
    const server = createFakeServer();
    const app = createFakeApp(server);
    const controller = createDeadlineController(app);
    const res = createFakeRes();
    controller.middleware({} as any, res as any, jest.fn());
    // The response never finishes: drain must time out instead of hanging.

    await controller.shutdownGracefully('SIGTERM');

    expect(server.closeAllConnections).toHaveBeenCalled();
    expect(app.close).toHaveBeenCalled();
  });

  it('still runs Nest teardown and reports failure if app.close rejects', async () => {
    const app = createFakeApp(createFakeServer());
    app.close.mockRejectedValue(new Error('boom'));
    const controller = createDeadlineController(app);

    await controller.shutdownGracefully('SIGTERM');
    expect(app.close).toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;
  });
});

describe('takeOverShutdownSignals', () => {
  const signals = ['SIGTERM', 'SIGINT'] as const;

  it('replaces existing signal listeners with a single draining handler', () => {
    const original = signals.map((signal) => process.listeners(signal));
    const nestLikeListener = jest.fn();
    process.on('SIGTERM', nestLikeListener);

    try {
      takeOverShutdownSignals(jest.fn());
      for (const signal of signals) {
        expect(process.listeners(signal)).toHaveLength(1);
      }
      expect(process.listeners('SIGTERM')).not.toContain(nestLikeListener);
    } finally {
      signals.forEach((signal, index) => {
        process.removeAllListeners(signal);
        original[index].forEach((listener) => process.on(signal, listener));
      });
    }
  });
});
