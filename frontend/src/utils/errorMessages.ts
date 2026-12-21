export interface ApiErrorLike {
  status?: number;
  statusCode?: number;
  retryAfter?: number | string | null;
  headers?: Record<string, string | undefined>;
  message?: string;
}

const DEFAULT_RATE_LIMIT_WAIT_SECONDS = 30;

/**
 * Parse a Retry-After header value. Supports both delay-seconds and HTTP-date
 * formats as defined by RFC 7231. Returns a wait time in seconds, or null when
 * the value cannot be interpreted.
 */
export function parseRetryAfter(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.ceil(value) : null;
  }

  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10);
  }

  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const deltaSeconds = Math.ceil((dateMs - Date.now()) / 1000);
    return deltaSeconds > 0 ? deltaSeconds : 0;
  }

  return null;
}

function getStatus(error: ApiErrorLike): number | undefined {
  return error.status ?? error.statusCode;
}

function getRetryAfter(error: ApiErrorLike): number | null {
  if (error.retryAfter !== undefined && error.retryAfter !== null) {
    return parseRetryAfter(error.retryAfter);
  }

  if (error.headers) {
    const headerValue =
      error.headers['retry-after'] ?? error.headers['Retry-After'];
    if (headerValue !== undefined) {
      return parseRetryAfter(headerValue);
    }
  }

  return null;
}

function formatWait(seconds: number): string {
  if (seconds <= 0) {
    return 'a moment';
  }
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? '' : 's'}`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * Returns true when the error represents a 429 rate-limit response.
 */
export function isRateLimitError(error: ApiErrorLike | null | undefined): boolean {
  if (!error) {
    return false;
  }
  return getStatus(error) === 429;
}

/**
 * Build a user-facing message for a rate-limited request that explains the
 * wait instead of showing a generic error.
 */
export function getRateLimitMessage(error: ApiErrorLike | null | undefined): string {
  const waitSeconds = error ? getRetryAfter(error) : null;
  const seconds = waitSeconds ?? DEFAULT_RATE_LIMIT_WAIT_SECONDS;
  return `Too many requests. Please wait ${formatWait(seconds)} and try again.`;
}

export const SUPPORT_EMAIL = 'support@carbonledger.io';
export const SUPPORT_HREF = `mailto:${SUPPORT_EMAIL}`;

const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.';

/**
 * Matches raw HTTP status text and status-code phrasing that must never be
 * shown to end users, e.g. "500 Internal Server Error", "Request failed with
 * status 502", "Failed to load order book: 503 Service Unavailable".
 */
const TECHNICAL_ERROR_PATTERN =
  /\b(?:[45]\d{2}\s+(?:internal server error|bad gateway|service unavailable|gateway timeout|not found|bad request|unauthorized|forbidden|too many requests|unprocessable entity|conflict|request timeout|method not allowed|not acceptable|payload too large|unsupported media type|im a teapot|unprocessable|gateway time-?out)\b|internal server error|bad gateway|service unavailable|gateway time-?out|request failed with status\s*\d{0,3}|status\s*code\s*\d{3}|http\s*[45]\d{2}|error\s*[45]\d{2}|[45]\d{2}\s*error)\b/i;

/**
 * Returns true when a message leaks raw HTTP status text or status codes that
 * should stay server-side.
 */
export function isTechnicalErrorMessage(message: string | null | undefined): boolean {
  if (!message) {
    return false;
  }
  return TECHNICAL_ERROR_PATTERN.test(message);
}

/**
 * Resolve a user-facing error message. Rate-limit (429) responses get a
 * dedicated retry hint; messages that leak raw HTTP status text are replaced
 * with plain language; everything else falls back to the provided message.
 */
export function getErrorMessage(
  error: ApiErrorLike | null | undefined,
  fallback = GENERIC_ERROR_MESSAGE
): string {
  if (isRateLimitError(error)) {
    return getRateLimitMessage(error);
  }
  const message = error?.message;
  if (!message || isTechnicalErrorMessage(message)) {
    return fallback;
  }
  return message;
}

/**
 * Log the technical details of an error server-side (or to the browser
 * console in the client) so the raw status code is never lost while the user
 * only ever sees plain language.
 */
export function logTechnicalError(
  error: ApiErrorLike | null | undefined,
  context: string
): void {
  const status = error ? getStatus(error) : undefined;
  // eslint-disable-next-line no-console
  console.error(`[${context}]`, {
    status,
    message: error?.message,
  });
}
