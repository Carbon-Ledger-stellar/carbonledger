import { Logger } from '@nestjs/common';
import { Writable } from 'stream';
import * as winston from 'winston';
import { AppLogger, createWinstonLogger } from './app-logger';
import { CorrelationIdContext } from './correlation-id.context';

/** Builds an AppLogger whose Winston output is captured as parsed JSON lines. */
function capturingLogger(level = 'debug') {
  const lines: Record<string, any>[] = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line));
      cb();
    },
  });
  const winstonLogger = createWinstonLogger(level);
  winstonLogger.clear();
  winstonLogger.add(new winston.transports.Stream({ stream: sink }));
  return { logger: new AppLogger(winstonLogger), lines };
}

describe('AppLogger (#1689)', () => {
  it('emits JSON with timestamp, level, service, correlationId, context and message', () => {
    const { logger, lines } = capturingLogger();

    CorrelationIdContext.run({ correlationId: 'corr-123' }, () => {
      logger.log('credits minted', 'CreditsService');
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual(
      expect.objectContaining({
        level: 'info',
        service: 'carbonledger-backend',
        correlationId: 'corr-123',
        context: 'CreditsService',
        message: 'credits minted',
      }),
    );
    expect(new Date(lines[0].timestamp).toString()).not.toBe('Invalid Date');
  });

  it('maps Nest error(message, stack, context) to level, stack and context', () => {
    const { logger, lines } = capturingLogger();
    const err = new Error('boom');

    logger.error('poll failed', err.stack, 'QueueModule');

    expect(lines[0]).toEqual(
      expect.objectContaining({ level: 'error', message: 'poll failed', context: 'QueueModule', stack: err.stack }),
    );
  });

  it('merges object metadata into the entry', () => {
    const { logger, lines } = capturingLogger();

    logger.warn('slow request', { durationMs: 5300 }, 'Http');

    expect(lines[0]).toEqual(
      expect.objectContaining({ level: 'warn', message: 'slow request', durationMs: 5300, context: 'Http' }),
    );
  });

  it('accepts Error instances as the message', () => {
    const { logger, lines } = capturingLogger();

    logger.error(new Error('kaboom'));

    expect(lines[0].message).toBe('kaboom');
    expect(lines[0].stack).toContain('kaboom');
  });

  it('respects the configured level', () => {
    const { logger, lines } = capturingLogger('info');

    logger.debug('hidden');
    logger.log('shown');

    expect(lines.map((l) => l.message)).toEqual(['shown']);
  });

  it('receives output from @nestjs/common Logger instances once installed', () => {
    const { logger, lines } = capturingLogger();
    Logger.overrideLogger(logger);
    try {
      new Logger('QueueModule').error('Initial certificate poll failed', 'stack-trace');
    } finally {
      Logger.overrideLogger(true);
    }

    expect(lines[0]).toEqual(
      expect.objectContaining({
        level: 'error',
        context: 'QueueModule',
        message: 'Initial certificate poll failed',
        stack: 'stack-trace',
      }),
    );
  });
});
