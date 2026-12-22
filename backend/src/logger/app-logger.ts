import { LoggerService as NestLoggerService, LogLevel } from '@nestjs/common';
import * as winston from 'winston';
import { CorrelationIdContext } from './correlation-id.context';

/**
 * Application-wide NestJS logger backed by Winston (#1689).
 *
 * Installed in main.ts via `NestFactory.create(AppModule, { logger: new AppLogger() })`,
 * so every `new Logger(Context)` from `@nestjs/common` in the codebase is routed
 * here and emitted as one JSON object per line:
 *
 *   {"timestamp":"…","level":"error","service":"carbonledger-backend",
 *    "correlationId":"…","context":"QueueModule","message":"…","stack":"…"}
 *
 * Services should never call console.* directly: use
 *   private readonly logger = new Logger(MyService.name);
 * The `no-console` ESLint rule enforces this.
 */

export const SERVICE_NAME = process.env.SERVICE_NAME ?? 'carbonledger-backend';

const NEST_TO_WINSTON_LEVEL: Record<LogLevel, string> = {
  fatal: 'error',
  error: 'error',
  warn: 'warn',
  log: 'info',
  debug: 'debug',
  verbose: 'verbose',
};

/** Adds the request correlation ID (from AsyncLocalStorage) to every entry. */
const correlationIdFormat = winston.format((info) => {
  if (!info.correlationId) {
    const correlationId = CorrelationIdContext.getCorrelationId();
    if (correlationId) info.correlationId = correlationId;
  }
  return info;
});

export function createWinstonLogger(level = process.env.LOG_LEVEL): winston.Logger {
  return winston.createLogger({
    level: (level ?? 'info').toLowerCase(),
    defaultMeta: { service: SERVICE_NAME },
    format: winston.format.combine(
      correlationIdFormat(),
      winston.format.timestamp(),
      winston.format.errors({ stack: true }),
      winston.format.json(),
    ),
    transports: [
      new winston.transports.Console({
        silent: process.env.NODE_ENV === 'test' && process.env.LOG_IN_TESTS !== 'true',
        // Errors go to stderr so container runtimes can tell them apart.
        stderrLevels: ['error'],
      }),
    ],
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Error);
}

export class AppLogger implements NestLoggerService {
  constructor(private readonly winstonLogger: winston.Logger = createWinstonLogger()) {}

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.write('log', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.write('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write('verbose', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write('fatal', message, optionalParams);
  }

  setLogLevels(levels: LogLevel[]): void {
    // Nest passes the enabled levels; Winston uses a single threshold, so pick
    // the most verbose one requested.
    const order: LogLevel[] = ['verbose', 'debug', 'log', 'warn', 'error', 'fatal'];
    const mostVerbose = order.find((l) => levels.includes(l));
    if (mostVerbose) this.winstonLogger.level = NEST_TO_WINSTON_LEVEL[mostVerbose];
  }

  /**
   * Nest calls loggers as `log(message, context?)` and
   * `error(message, stack?, context?)`. A trailing string is the context; for
   * errors a preceding string is the stack. Objects are merged into the entry.
   */
  private write(level: LogLevel, message: unknown, params: unknown[]): void {
    const rest = [...params];
    const entry: Record<string, unknown> = {};

    if (rest.length > 0 && typeof rest[rest.length - 1] === 'string') {
      entry.context = rest.pop();
    }
    if ((level === 'error' || level === 'fatal') && rest.length > 0 && (typeof rest[0] === 'string' || rest[0] === undefined)) {
      const stack = rest.shift();
      if (stack) entry.stack = stack;
    }
    for (const extra of rest) {
      if (extra instanceof Error) {
        entry.stack ??= extra.stack;
        entry.error = extra.message;
      } else if (isPlainObject(extra)) {
        Object.assign(entry, extra);
      } else if (extra !== undefined) {
        (entry.params as unknown[] | undefined) ??= [];
        (entry.params as unknown[]).push(extra);
      }
    }

    let text: string;
    if (message instanceof Error) {
      text = message.message;
      entry.stack ??= message.stack;
    } else if (isPlainObject(message)) {
      const { message: inner, ...fields } = message;
      Object.assign(entry, fields);
      text = typeof inner === 'string' ? inner : JSON.stringify(message);
    } else {
      text = typeof message === 'string' ? message : JSON.stringify(message);
    }

    if (level === 'fatal') entry.fatal = true;
    this.winstonLogger.log(NEST_TO_WINSTON_LEVEL[level], text, entry);
  }
}
