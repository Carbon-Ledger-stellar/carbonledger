import { Logger } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface RequestContext {
  requestId: string;
}

const requestContext = new AsyncLocalStorage<RequestContext>();

/**
 * Run a callback within a request-scoped context so that every log line
 * emitted during the request carries the same request ID.
 */
export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return requestContext.run({ requestId }, fn);
}

/**
 * Returns the request ID bound to the current async context, if any.
 */
export function getRequestId(): string | undefined {
  return requestContext.getStore()?.requestId;
}

/**
 * Generates a new request ID when the incoming request does not supply one.
 */
export function resolveRequestId(incoming?: string | string[]): string {
  if (typeof incoming === 'string' && incoming.trim().length > 0) {
    return incoming.trim();
  }
  if (Array.isArray(incoming) && incoming.length > 0 && incoming[0].trim().length > 0) {
    return incoming[0].trim();
  }
  return randomUUID();
}

const nestLogger = new Logger('App');

/**
 * Routes through the @nestjs/common Logger (#1689), so output is the
 * structured JSON produced by AppLogger (timestamp, level, service,
 * correlationId, message) instead of free-form console text.
 */
function emit(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  const requestId = getRequestId();
  const fields: Record<string, unknown> = { ...(meta ?? {}) };
  if (requestId) fields.requestId = requestId;
  const hasFields = Object.keys(fields).length > 0;

  switch (level) {
    case 'error':
      // Nest signature: error(message, stack?, ...meta)
      if (hasFields) nestLogger.error(message, undefined, fields);
      else nestLogger.error(message);
      break;
    case 'warn':
      if (hasFields) nestLogger.warn(message, fields);
      else nestLogger.warn(message);
      break;
    case 'debug':
      if (hasFields) nestLogger.debug(message, fields);
      else nestLogger.debug(message);
      break;
    default:
      if (hasFields) nestLogger.log(message, fields);
      else nestLogger.log(message);
  }
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => emit('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
};

export default logger;
