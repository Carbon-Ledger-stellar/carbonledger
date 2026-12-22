/**
 * Exponential-backoff retry for calls to the IPFS pinning service (#1693).
 *
 * Pinata occasionally returns 5xx / 429 or drops the connection. Those are
 * transient, so the call is retried with exponential backoff and jitter:
 * delay(n) = min(maxDelayMs, baseDelayMs * 2^(n-1)) ± 20 %.
 * Client errors (4xx other than 408/429) are permanent and are NOT retried.
 */

export interface IpfsRetryOptions {
  /** Total attempts including the first one. Default 5. */
  attempts?: number;
  /** Delay before the first retry. Default 1000 ms. */
  baseDelayMs?: number;
  /** Upper bound for any single backoff delay. Default 60 000 ms. */
  maxDelayMs?: number;
  /** Called before each retry with the attempt that just failed (1-based). */
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export const IPFS_RETRY_DEFAULTS = {
  attempts: 5,
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
} as const;

/** Error raised when every attempt failed with a retryable error. */
export class IpfsRetryExhaustedError extends Error {
  constructor(
    public readonly attempts: number,
    public readonly lastError: unknown,
  ) {
    super(
      `IPFS request failed after ${attempts} attempts: ${
        (lastError as any)?.message ?? String(lastError)
      }`,
    );
    this.name = "IpfsRetryExhaustedError";
  }
}

/** HTTP status of an axios-style error, if any. */
function statusOf(error: unknown): number | undefined {
  return (error as any)?.response?.status;
}

/**
 * True for failures worth retrying: no response at all (network error,
 * timeout, connection reset), 5xx, 408 Request Timeout and 429 Too Many Requests.
 */
export function isRetryableIpfsError(error: unknown): boolean {
  const status = statusOf(error);
  if (status === undefined) {
    // Our own validation errors are plain Errors without `isAxiosError`.
    return Boolean((error as any)?.isAxiosError || (error as any)?.code);
  }
  return status >= 500 || status === 408 || status === 429;
}

export function backoffDelayMs(
  attempt: number,
  baseDelayMs: number = IPFS_RETRY_DEFAULTS.baseDelayMs,
  maxDelayMs: number = IPFS_RETRY_DEFAULTS.maxDelayMs,
  random: () => number = Math.random,
): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
  const jitter = exp * 0.2 * (random() * 2 - 1);
  return Math.max(0, Math.min(maxDelayMs, Math.round(exp + jitter)));
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Run `fn`, retrying transient IPFS failures. Non-retryable errors are
 * rethrown immediately; exhausting all attempts throws IpfsRetryExhaustedError.
 */
export async function withIpfsRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: IpfsRetryOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? IPFS_RETRY_DEFAULTS.attempts;
  const baseDelayMs = options.baseDelayMs ?? IPFS_RETRY_DEFAULTS.baseDelayMs;
  const maxDelayMs = options.maxDelayMs ?? IPFS_RETRY_DEFAULTS.maxDelayMs;
  const sleep = options.sleep ?? defaultSleep;

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (!isRetryableIpfsError(error)) throw error;
      if (attempt === attempts) break;
      const delay = backoffDelayMs(attempt, baseDelayMs, maxDelayMs);
      options.onRetry?.(error, attempt, delay);
      await sleep(delay);
    }
  }
  throw new IpfsRetryExhaustedError(attempts, lastError);
}
