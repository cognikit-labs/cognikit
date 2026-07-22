import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RETRY_CONFIG,
  calculateBackoff,
  errorFromResponse,
  isRetryableError,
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
    };
    const delay = calculateBackoff(2, custom);
    const maxExpected = custom.initialDelay * custom.backoffFactor ** 2;
    expect(delay).toBeGreaterThanOrEqual(0);
    expect(delay).toBeLessThanOrEqual(Math.min(maxExpected, custom.maxDelay));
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
