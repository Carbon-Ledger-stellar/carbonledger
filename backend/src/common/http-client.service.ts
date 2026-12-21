import {
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';

/** Timeout applied to every outbound HTTP call (issue #1678). */
export const HTTP_TIMEOUT_MS = 10_000;

/** Circuit-breaker tuning for carbon registry requests. */
export const CIRCUIT_FAILURE_THRESHOLD = 5;
export const CIRCUIT_RESET_TIMEOUT_MS = 30_000;

type CircuitState = 'closed' | 'open' | 'half-open';

/**
 * Shared HTTP client for external calls (carbon registries, webhooks, etc.).
 *
 * - Every request carries a 10s timeout.
 * - Carbon registry calls are wrapped in a simple circuit breaker.
 * - Timeouts are mapped to 504 Gateway Timeout; an open circuit to 503.
 */
@Injectable()
export class HttpClientService {
  private readonly logger = new Logger(HttpClientService.name);
  private readonly client: AxiosInstance;

  private circuitState: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private circuitOpenedAt = 0;

  constructor() {
    this.client = axios.create({ timeout: HTTP_TIMEOUT_MS });
  }

  /** GET with timeout + optional circuit breaker. */
  async get<T = unknown>(
    url: string,
    config: AxiosRequestConfig = {},
    useCircuitBreaker = false,
  ): Promise<AxiosResponse<T>> {
    return this.request<T>({ ...config, url, method: 'GET' }, useCircuitBreaker);
  }

  /** POST with timeout + optional circuit breaker. */
  async post<T = unknown>(
    url: string,
    data?: unknown,
    config: AxiosRequestConfig = {},
    useCircuitBreaker = false,
  ): Promise<AxiosResponse<T>> {
    return this.request<T>({ ...config, url, method: 'POST', data }, useCircuitBreaker);
  }

  /** Core request path: timeout enforcement, circuit breaker, error mapping. */
  async request<T = unknown>(
    config: AxiosRequestConfig,
    useCircuitBreaker = false,
  ): Promise<AxiosResponse<T>> {
    if (useCircuitBreaker) {
      this.assertCircuitClosed();
    }

    try {
      const response = await this.client.request<T>({
        timeout: HTTP_TIMEOUT_MS,
        ...config,
      });
      if (useCircuitBreaker) {
        this.onSuccess();
      }
      return response;
    } catch (error) {
      if (this.isTimeout(error)) {
        if (useCircuitBreaker) {
          this.onFailure();
        }
        this.logger.warn(`External request timed out after ${HTTP_TIMEOUT_MS}ms: ${config.url}`);
        throw new GatewayTimeoutException(
          `Upstream request to ${config.url} timed out after ${HTTP_TIMEOUT_MS}ms`,
        );
      }
      if (useCircuitBreaker) {
        this.onFailure();
      }
      throw error;
    }
  }

  /** True when the error represents an axios timeout / abort. */
  private isTimeout(error: unknown): boolean {
    const e = error as { code?: string; message?: string } | undefined;
    if (!e) return false;
    return (
      e.code === 'ECONNABORTED' ||
      e.code === 'ETIMEDOUT' ||
      (typeof e.message === 'string' && /timeout/i.test(e.message))
    );
  }

  private assertCircuitClosed(): void {
    if (this.circuitState === 'open') {
      const elapsed = Date.now() - this.circuitOpenedAt;
      if (elapsed < CIRCUIT_RESET_TIMEOUT_MS) {
        throw new ServiceUnavailableException('Carbon registry circuit breaker is open');
      }
      this.circuitState = 'half-open';
    }
  }

  private onSuccess(): void {
    this.consecutiveFailures = 0;
    this.circuitState = 'closed';
  }

  private onFailure(): void {
    this.consecutiveFailures += 1;
    if (
      this.circuitState === 'half-open' ||
      this.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD
    ) {
      this.circuitState = 'open';
      this.circuitOpenedAt = Date.now();
      this.logger.error('Carbon registry circuit breaker opened');
    }
  }
}
