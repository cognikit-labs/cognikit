/**
 * Retry policy for the pipeline: exponential backoff with full jitter,
 * `Retry-After` support, and a default that retries network errors, 429 and
 * 5xx but never other 4xx.
 */

export interface RetryConfig {
  /** Default 3. */
  maxRetries?: number;
  /** Delay before the first retry, in ms. Default 1000. */
  initialDelay?: number;
  /** Cap on the backoff delay, in ms. Default 30000. */
  maxDelay?: number;
  /** Growth per attempt: `initialDelay * backoffFactor ** attempt`. Default 2. */
  backoffFactor?: number;
  /** Cap on a server's `Retry-After` delay, in ms. Default 120000. */
  maxRetryAfterDelay?: number;
  /** Decide whether to retry. Defaults to `isRetryableError`. */
  retryOn?: (error: RetryableError) => boolean;
}

/** What a retry decision gets to look at. */
export interface RetryableError {
  message: string;
  /** HTTP status; undefined for network errors. */
  status?: number;
  /** `false` forces no retry regardless of `status`. */
  retryable?: boolean;
  /** Delay the server asked for via `Retry-After`, in ms. */
  retryAfterMs?: number;
  cause?: unknown;
}

/** Default policy: retry network errors (no status), 429 and 5xx. */
export function isRetryableError(error: RetryableError): boolean {
  if (error.status === undefined) {
    return true;
  }
  if (error.status === 429) {
    return true;
  }
  if (error.status >= 500 && error.status < 600) {
    return true;
  }
  return false;
}

export const DEFAULT_RETRY_CONFIG: Required<Omit<RetryConfig, 'retryOn'>> = {
  maxRetries: 3,
  initialDelay: 1000,
  maxDelay: 30000,
  backoffFactor: 2,
  maxRetryAfterDelay: 120000,
};

/**
 * Delay before retry number `attempt` (0-based), in ms.
 *
 * A server-provided `retryAfterMs` is used as-is (capped). Otherwise it is
 * a random value in `[0, min(maxDelay, initialDelay * backoffFactor ** attempt))`
 * — "full jitter", which spreads out clients retrying at the same time.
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
  return Math.floor(Math.random() * cappedDelay);
}

/**
 * Parse a `Retry-After` header (seconds, or an HTTP date) into ms.
 * Returns `undefined` if missing or unparseable.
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

/** Wait `ms`, or less if `signal` aborts first. Never rejects. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** An Error for a failed HTTP response, carrying `status` and `retryAfterMs`. */
export function errorFromResponse(response: Response, body: string): RetryableError {
  const retryAfterMs = parseRetryAfter(response.headers?.get?.('retry-after'));
  return Object.assign(
    new Error(`HTTP ${response.status}: ${response.statusText} — ${body.slice(0, 200)}`),
    { status: response.status, retryAfterMs, cause: response },
  );
}

/**
 * Turn anything thrown into a `RetryableError`, keeping `status`,
 * `retryable` and `retryAfterMs` if the error already carries them.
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
