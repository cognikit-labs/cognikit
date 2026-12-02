import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RETRY_CONFIG,
  calculateBackoff,
  errorFromException,
  errorFromResponse,
  isRetryableError,
  parseRetryAfter,
  sleep,
} from '../stream/retry.js';
import type { RetryableError } from '../stream/retry.js';

// ---------------------------------------------------------------------------
// isRetryableError
// ---------------------------------------------------------------------------

describe('isRetryableError', () => {
  it('retries network errors (no status)', () => {
    const error: RetryableError = {
      message: 'Failed to fetch',
      status: undefined,
    };
    expect(isRetryableError(error)).toBe(true);
  });

  it('retries rate limit errors (429)', () => {
    const error: RetryableError = {
      message: 'Too Many Requests',
      status: 429,
    };
    expect(isRetryableError(error)).toBe(true);
  });

  it('retries server errors (5xx)', () => {
    expect(isRetryableError({ message: 'Internal Error', status: 500 })).toBe(true);
    expect(isRetryableError({ message: 'Bad Gateway', status: 502 })).toBe(true);
    expect(isRetryableError({ message: 'Service Unavailable', status: 503 })).toBe(true);
  });

  it('does NOT retry client errors (4xx except 429)', () => {
    expect(isRetryableError({ message: 'Bad Request', status: 400 })).toBe(false);
    expect(isRetryableError({ message: 'Unauthorized', status: 401 })).toBe(false);
    expect(isRetryableError({ message: 'Forbidden', status: 403 })).toBe(false);
    expect(isRetryableError({ message: 'Not Found', status: 404 })).toBe(false);
  });

  it('does NOT retry 200+ (not errors)', () => {
    expect(isRetryableError({ message: 'OK', status: 200 })).toBe(false);
    expect(isRetryableError({ message: 'Created', status: 201 })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// calculateBackoff
// ---------------------------------------------------------------------------

describe('calculateBackoff', () => {
  it('first retry has delay between 0 and initialDelay', () => {
    const delay = calculateBackoff(0, DEFAULT_RETRY_CONFIG);
    expect(delay).toBeGreaterThanOrEqual(0);
    expect(delay).toBeLessThanOrEqual(DEFAULT_RETRY_CONFIG.initialDelay);
  });

  it('second retry is larger than first (up to initialDelay * backoffFactor)', () => {
    const delay = calculateBackoff(1, DEFAULT_RETRY_CONFIG);
    const maxExpected = DEFAULT_RETRY_CONFIG.initialDelay * DEFAULT_RETRY_CONFIG.backoffFactor;
    expect(delay).toBeGreaterThanOrEqual(0);
    expect(delay).toBeLessThanOrEqual(maxExpected);
  });

  it('delay is capped at maxDelay', () => {
    // With a huge attempt number, the delay should still be capped
    const delay = calculateBackoff(100, DEFAULT_RETRY_CONFIG);
    expect(delay).toBeLessThanOrEqual(DEFAULT_RETRY_CONFIG.maxDelay);
  });

  it('produces different values (random jitter)', () => {
    // Run multiple times — values should vary (probabilistic test)
    const delays = new Set<number>();
    for (let i = 0; i < 20; i++) {
      delays.add(calculateBackoff(2, DEFAULT_RETRY_CONFIG));
    }
    // With 20 runs, we expect at least 2 different values (99.9%+ probability)
    expect(delays.size).toBeGreaterThan(1);
  });

  it('respects custom config', () => {
    const custom = {
      maxRetries: 5,
      initialDelay: 500,
      maxDelay: 10000,
      backoffFactor: 3,
      maxRetryAfterDelay: 120000,
    };
    const delay = calculateBackoff(2, custom);
    const maxExpected = custom.initialDelay * custom.backoffFactor ** 2;
    expect(delay).toBeGreaterThanOrEqual(0);
    expect(delay).toBeLessThanOrEqual(Math.min(maxExpected, custom.maxDelay));
  });

  it('uses retryAfterMs directly (no jitter) when provided', () => {
    const delay = calculateBackoff(0, DEFAULT_RETRY_CONFIG, 5000);
    expect(delay).toBe(5000);
  });

  it('caps retryAfterMs at maxRetryAfterDelay', () => {
    const delay = calculateBackoff(0, DEFAULT_RETRY_CONFIG, 999999);
    expect(delay).toBe(DEFAULT_RETRY_CONFIG.maxRetryAfterDelay);
  });

  it('clamps a negative retryAfterMs to zero', () => {
    const delay = calculateBackoff(0, DEFAULT_RETRY_CONFIG, -500);
    expect(delay).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// parseRetryAfter
// ---------------------------------------------------------------------------

describe('parseRetryAfter', () => {
  it('parses delay-seconds form', () => {
    expect(parseRetryAfter('120')).toBe(120000);
  });

  it('parses HTTP-date form', () => {
    const future = new Date(Date.now() + 60000).toUTCString();
    const ms = parseRetryAfter(future);
    expect(ms).toBeGreaterThan(55000);
    expect(ms).toBeLessThanOrEqual(60000);
  });

  it('returns undefined for missing header', () => {
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter(undefined)).toBeUndefined();
  });

  it('returns undefined for unparseable header', () => {
    expect(parseRetryAfter('not-a-valid-value')).toBeUndefined();
  });

  it('clamps a past HTTP-date to zero', () => {
    const past = new Date(Date.now() - 60000).toUTCString();
    expect(parseRetryAfter(past)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// errorFromResponse
// ---------------------------------------------------------------------------

describe('errorFromResponse', () => {
  it('returns an Error instance with status and cause', () => {
    const response = { status: 429, statusText: 'Too Many Requests' } as Response;
    const err = errorFromResponse(response, '{"error":{"message":"quota exceeded"}}');

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('HTTP 429');
    expect(err.message).toContain('quota exceeded');
    expect(err.status).toBe(429);
    expect(err.cause).toBe(response);
  });

  it('truncates body to 200 characters', () => {
    const response = { status: 500, statusText: 'Internal Error' } as Response;
    const longBody = 'x'.repeat(300);
    const err = errorFromResponse(response, longBody);

    expect(err.message.length).toBeLessThan(300);
    expect(err.status).toBe(500);
  });

  it('extracts retryAfterMs from a Retry-After header', () => {
    const response = {
      status: 429,
      statusText: 'Too Many Requests',
      headers: new Headers({ 'retry-after': '30' }),
    } as Response;
    const err = errorFromResponse(response, '{}');
    expect(err.retryAfterMs).toBe(30000);
  });

  it('leaves retryAfterMs undefined when there is no headers object', () => {
    const response = { status: 500, statusText: 'Internal Error' } as Response;
    const err = errorFromResponse(response, '{}');
    expect(err.retryAfterMs).toBeUndefined();
  });

  it('leaves retryAfterMs undefined when the header is absent', () => {
    const response = {
      status: 500,
      statusText: 'Internal Error',
      headers: new Headers(),
    } as Response;
    const err = errorFromResponse(response, '{}');
    expect(err.retryAfterMs).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// errorFromException
// ---------------------------------------------------------------------------

describe('errorFromException', () => {
  it('preserves status/retryable/retryAfterMs already attached to the error', () => {
    const err = Object.assign(new Error('nope'), {
      status: 400,
      retryable: false,
      retryAfterMs: undefined,
    });
    const result = errorFromException(err);
    expect(result.status).toBe(400);
    expect(result.retryable).toBe(false);
    expect(result.cause).toBe(err);
  });

  it('preserves retryAfterMs from errorFromResponse-produced errors', () => {
    const response = {
      status: 429,
      statusText: 'Too Many Requests',
      headers: new Headers({ 'retry-after': '5' }),
    } as Response;
    const responseErr = errorFromResponse(response, '{}');
    const result = errorFromException(responseErr);
    expect(result.retryAfterMs).toBe(5000);
    expect(result.status).toBe(429);
  });

  it('defaults status/retryable/retryAfterMs to undefined for a plain Error', () => {
    const result = errorFromException(new Error('network down'));
    expect(result.status).toBeUndefined();
    expect(result.retryable).toBeUndefined();
    expect(result.retryAfterMs).toBeUndefined();
  });

  it('handles non-Error thrown values', () => {
    const result = errorFromException('a plain string');
    expect(result.message).toBe('a plain string');
    expect(result.status).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// DEFAULT_RETRY_CONFIG
// ---------------------------------------------------------------------------

describe('DEFAULT_RETRY_CONFIG', () => {
  it('has sensible values', () => {
    expect(DEFAULT_RETRY_CONFIG.maxRetries).toBe(3);
    expect(DEFAULT_RETRY_CONFIG.initialDelay).toBe(1000);
    expect(DEFAULT_RETRY_CONFIG.maxDelay).toBe(30000);
    expect(DEFAULT_RETRY_CONFIG.backoffFactor).toBe(2);
  });
});

describe('sleep', () => {
  it('waits the given time', async () => {
    const start = Date.now();
    await sleep(30);
    expect(Date.now() - start).toBeGreaterThanOrEqual(25);
  });

  it('resolves early when the signal aborts', async () => {
    const controller = new AbortController();
    const start = Date.now();
    setTimeout(() => controller.abort(), 10);
    await sleep(10_000, controller.signal);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('resolves immediately for an already-aborted signal', async () => {
    const start = Date.now();
    await sleep(10_000, AbortSignal.abort());
    expect(Date.now() - start).toBeLessThan(50);
  });
});
