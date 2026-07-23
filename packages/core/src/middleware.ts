/**
 * Middleware system for intercepting and transforming streaming requests/responses.
 *
 * Middleware wraps the streaming pipeline, allowing you to:
 * - Modify outgoing requests (headers, body, URL)
 * - Filter or transform incoming stream chunks
 * - Handle errors and optionally recover
 *
 * Middleware runs in registration order. Each middleware's `transformChunk`
 * receives every chunk the pipeline emits. Returning `null` filters out
 * the chunk entirely.
 */

import type { StreamChunk } from './types.js';

// ---------------------------------------------------------------------------
// Middleware types
// ---------------------------------------------------------------------------

/** Request info passed to middleware before fetch. */
export interface RequestContext {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** Return value from `transformRequest` — partial overrides. */
export interface RequestTransform {
  url?: string;
  init?: RequestInit;
  body?: Record<string, unknown>;
}

/**
 * A single middleware instance.
 *
 * Each method is optional — only implement the stages you need.
 * Middleware runs synchronously in registration order.
 */
export interface StreamMiddleware {
  /** Unique name for debugging. */
  name: string;

  /**
   * Transform the outgoing request before fetch.
   * Return a partial object to override fields, or void to pass through unchanged.
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: void is intentional for callback signatures — it allows callers to return nothing (pass-through)
  transformRequest?: (ctx: RequestContext) => RequestTransform | void;

  /**
   * Transform an incoming stream chunk before the consumer sees it.
   * - Return a StreamChunk to replace the chunk
   * - Return `null` to filter out (suppress) the chunk
   * - Return `void` / `undefined` to pass through unchanged
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: intentional callback pass-through
  transformChunk?: (chunk: StreamChunk) => StreamChunk | null | void;

  /**
   * Called when a non-recoverable error occurs.
   * - Return a StreamChunk to emit instead of the error (e.g., a friendly error message)
   * - Return `void` to let the error propagate normally
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: intentional callback pass-through
  onError?: (error: Error) => StreamChunk | void;
}

// ---------------------------------------------------------------------------
// Middleware application
// ---------------------------------------------------------------------------

/**
 * Apply `transformRequest` from all middleware to a request context.
 * Each middleware sees the output of the previous one.
 */
export function applyRequestMiddleware(
  middleware: StreamMiddleware[],
  ctx: RequestContext,
): RequestContext {
  let result = ctx;
  for (const mw of middleware) {
    if (!mw.transformRequest) continue;
    const override = mw.transformRequest(result);
    if (override) {
      result = {
        url: override.url ?? result.url,
        init: {
          ...result.init,
          ...override.init,
          headers: {
            ...result.init.headers,
            ...override.init?.headers,
          },
        },
        body: { ...result.body, ...override.body },
      };
    }
  }
  return result;
}

/**
 * Run a chunk through all middleware's `transformChunk` methods.
 * Returns the transformed chunk, or `null` if it was filtered out.
 */
export function applyChunkMiddleware(
  middleware: StreamMiddleware[],
  chunk: StreamChunk,
): StreamChunk | null {
  let result: StreamChunk | null = chunk;
  for (const mw of middleware) {
    if (!mw.transformChunk) continue;
    if (result === null) return null;
    const transformed = mw.transformChunk(result);
    if (transformed === null) return null; // Explicitly filtered
    if (transformed !== undefined) result = transformed;
  }
  return result;
}

/**
 * Run an error through all middleware's `onError` handlers.
 * Returns the first recovery chunk, or `null` if no middleware handled it.
 */
export function applyErrorMiddleware(
  middleware: StreamMiddleware[],
  error: Error,
): StreamChunk | null {
  for (const mw of middleware) {
    if (!mw.onError) continue;
    const recovered = mw.onError(error);
    if (recovered) return recovered;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Built-in middleware
// ---------------------------------------------------------------------------

/**
 * Middleware that adds an Authorization header to every request.
 *
 * @example
 * ```ts
 * import { authMiddleware } from '@cognikit/core';
 * streamChat({ ..., middleware: [authMiddleware('Bearer my-token')] })
 * ```
 */
export function authMiddleware(token: string): StreamMiddleware {
  return {
    name: 'auth',
    transformRequest(_ctx) {
      return {
        init: {
          headers: { Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}` },
        },
      };
    },
  };
}

/**
 * Middleware that logs every chunk to the console.
 * Useful for debugging during development.
 */
export function debugMiddleware(prefix = '[CogniKit]'): StreamMiddleware {
  return {
    name: 'debug',
    transformChunk(chunk) {
      if (chunk.type === 'error') {
        console.warn(`${prefix} error:`, chunk.error);
      } else if (chunk.type === 'finish') {
        console.info(`${prefix} finished:`, chunk.finishReason);
      }
    },
    onError(error) {
      console.error(`${prefix} pipeline error:`, error.message);
    },
  };
}
