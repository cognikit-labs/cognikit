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
   * Ceiling applied to a server-provided `Retry-After` delay, separate from
   * `maxDelay` (which only bounds our own jittered exponential backoff).
   * Default: 120000ms (2 minutes).
   */
  maxRetryAfterDelay?: number;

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
  /**
   * Explicit retry override. `false` forces no retry regardless of `status`
   * (e.g. a non-retryable 4xx); `undefined` defers to status-based rules.
   */
  retryable?: boolean;
  /** Server-requested delay (from a `Retry-After` header), in milliseconds. */
  retryAfterMs?: number;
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
  maxRetryAfterDelay: 120000,
};

/**
 * Calculate the delay for a given retry attempt.
 *
 * If the server provided an explicit `Retry-After` delay (`retryAfterMs`),
 * that value is honored directly (capped at `maxRetryAfterDelay`, no
 * jitter — the server already told us exactly how long to wait). Otherwise
 * falls back to exponential backoff with full jitter:
 *
 * delay = random(0, min(maxDelay, initialDelay * backoffFactor^attempt))
 *
 * Full jitter spreads retries evenly across the backoff window, preventing
 * thundering herd problems.
 *
 * @param attempt - Zero-based retry attempt number (0 = first retry)
 * @param config - Retry configuration
 * @param retryAfterMs - Server-requested delay, if any (from a `Retry-After` header)
 * @returns Delay in milliseconds
 */
export function calculateBackoff(
  attempt: number,
  config: Required<Omit<RetryConfig, 'retryOn'>> = DEFAULT_RETRY_CONFIG,
  retryAfterMs?: number,
): number {
  if (retryAfterMs !== undefined) {
    const maxRetryAfterDelay = config.maxRetryAfterDelay ?? DEFAULT_RETRY_CONFIG.maxRetryAfterDelay;
    return Math.max(0, Math.min(retryAfterMs, maxRetryAfterDelay));
  }
  const exponentialDelay = config.initialDelay * config.backoffFactor ** attempt;
  const cappedDelay = Math.min(exponentialDelay, config.maxDelay);
  // Full jitter: random between 0 and cappedDelay
  return Math.floor(Math.random() * cappedDelay);
}

/**
 * Parse a `Retry-After` header value into milliseconds.
 *
 * Supports both forms defined by the HTTP spec: a number of delay-seconds
 * (`"120"`) and an HTTP-date (`"Wed, 21 Oct 2026 07:28:00 GMT"`). Returns
 * `undefined` if the header is missing or unparseable.
 */
export function parseRetryAfter(header: string | null | undefined): number | undefined {
  if (!header) return undefined;

  const seconds = Number(header);
  if (!Number.isNaN(seconds)) {
    return Math.max(0, seconds * 1000);
  }

  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }

  return undefined;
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
  const retryAfterMs = parseRetryAfter(response.headers?.get?.('retry-after'));
  return Object.assign(
    new Error(`HTTP ${response.status}: ${response.statusText} — ${body.slice(0, 200)}`),
    { status: response.status, retryAfterMs, cause: response },
  );
}

/**
 * Create a RetryableError from a thrown exception (e.g., TypeError from fetch,
 * or the classified Error thrown by `validateResponse`).
 *
 * Preserves `.status`/`.retryable`/`.retryAfterMs` if already attached to the
 * error (e.g. by `validateResponse`'s non-retryable-4xx path or by
 * `errorFromResponse` above) — these must survive the round-trip through a
 * thrown exception so `streamCore`'s retry decision sees the real values
 * instead of always falling back to "network error, always retry."
 */
export function errorFromException(err: unknown): RetryableError {
  if (err instanceof Error) {
    const withMeta = err as Error & {
      status?: number;
      retryable?: boolean;
      retryAfterMs?: number;
    };
    return {
      message: err.message,
      status: withMeta.status,
      retryable: withMeta.retryable,
      retryAfterMs: withMeta.retryAfterMs,
      cause: err,
    };
  }
  return {
    message: String(err),
    status: undefined,
    cause: err,
  };
}
