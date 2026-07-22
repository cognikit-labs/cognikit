/**
 * Retry configuration and exponential backoff logic for streaming requests.
 *
 * Implements a configurable retry strategy with exponential backoff
 * and jitter. Used by the streaming pipeline to transparently recover
 * from transient failures (network errors, rate limits, 5xx responses).
 *
 * Design decisions:
 * - Does NOT retry 4xx errors (client mistakes shouldn't be retried)
 * - Adds random jitter to prevent thundering herd on rate-limited APIs
 * - Caps total delay to prevent unbounded waiting
 * - Supports custom retry predicates for application-specific logic
 */

/** Configuration for the retry/backoff strategy. */
export interface RetryConfig {
  /** Maximum number of retry attempts (default: 3). */
  maxRetries?: number;

  /** Initial delay in milliseconds before the first retry (default: 1000ms). */
  initialDelay?: number;

  /** Maximum delay in milliseconds between retries (default: 30000ms). */
  maxDelay?: number;

  /**
   * Multiplier applied to the delay on each subsequent retry.
   * delay = min(initialDelay * backoffFactor^attempt, maxDelay).
   * Default: 2 (standard exponential backoff).
   */
  backoffFactor?: number;

  /**
   * Custom predicate to decide if a given error is retryable.
   * Return `true` to retry, `false` to give up immediately.
   *
   * Default behavior (when not provided):
   * - Network errors (TypeError from fetch): retryable
   * - HTTP 429 (Rate Limit): retryable
   * - HTTP 5xx (Server Error): retryable
   * - Everything else: non-retryable
   */
  retryOn?: (error: RetryableError) => boolean;
}

/** Structured error type for retry decisions. */
export interface RetryableError {
  /** The original error message. */
  message: string;
  /** HTTP status code if the error came from a response (undefined for network errors). */
  status?: number;
  /** The original error object for inspection. */
  cause?: unknown;
}

/**
 * Determine whether an error is retryable using the default rules.
 * Exported so custom `retryOn` predicates can delegate to it.
 */
export function isRetryableError(error: RetryableError): boolean {
  // Network errors (fetch throws TypeError when network is unreachable)
  if (error.status === undefined) {
    return true;
  }

  // Rate limiting — always retry (server asked us to back off)
  if (error.status === 429) {
    return true;
  }

  // Server errors — transient, worth retrying
  if (error.status >= 500 && error.status < 600) {
    return true;
  }

  // Client errors (4xx except 429) — non-retryable
  return false;
}

/** Default retry configuration. */
export const DEFAULT_RETRY_CONFIG: Required<Omit<RetryConfig, 'retryOn'>> = {
  maxRetries: 3,
  initialDelay: 1000,
  maxDelay: 30000,
  backoffFactor: 2,
};

/**
 * Calculate the delay for a given retry attempt using exponential backoff
 * with full jitter.
 *
 * Full jitter: delay = random(0, min(maxDelay, initialDelay * backoffFactor^attempt))
 * This spreads retries evenly across the backoff window, preventing
 * thundering herd problems.
 *
 * @param attempt - Zero-based retry attempt number (0 = first retry)
 * @param config - Retry configuration
 * @returns Delay in milliseconds
 */
export function calculateBackoff(
  attempt: number,
  config: Required<Omit<RetryConfig, 'retryOn'>> = DEFAULT_RETRY_CONFIG,
): number {
  const exponentialDelay = config.initialDelay * config.backoffFactor ** attempt;
  const cappedDelay = Math.min(exponentialDelay, config.maxDelay);
  // Full jitter: random between 0 and cappedDelay
  return Math.floor(Math.random() * cappedDelay);
}

/**
 * Sleep for a given number of milliseconds.
 * Returns a promise that resolves after the delay.
 * Does NOT throw on AbortSignal (caller handles cancellation).
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Create a RetryableError from a fetch Response.
 */
export function errorFromResponse(response: Response, body: string): RetryableError {
  return Object.assign(
    new Error(`HTTP ${response.status}: ${response.statusText} — ${body.slice(0, 200)}`),
    { status: response.status, cause: response },
  );
}

/**
 * Create a RetryableError from a thrown exception (e.g., TypeError from fetch).
 */
export function errorFromException(err: unknown): RetryableError {
  if (err instanceof Error) {
    return {
      message: err.message,
      status: undefined,
      cause: err,
    };
  }
  return {
    message: String(err),
    status: undefined,
    cause: err,
  };
}
