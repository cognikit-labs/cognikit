/**
 * Middleware hooks into the pipeline at three points, in registration order:
 * `transformRequest` before fetch, `transformChunk` for every chunk (return
 * `null` to drop it), and `onError` to turn an error into a chunk.
 */

import type { StreamChunk } from './types.js';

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

/** A middleware; implement only the hooks you need. All run synchronously. */
export interface StreamMiddleware {
  /** For debugging. */
  name: string;

  /** Return fields to override, or nothing to leave the request as is. */
  // biome-ignore lint/suspicious/noConfusingVoidType: void is intentional for callback signatures — it allows callers to return nothing (pass-through)
  transformRequest?: (ctx: RequestContext) => RequestTransform | void;

  /** Return a replacement chunk, `null` to drop it, or nothing to keep it. */
  // biome-ignore lint/suspicious/noConfusingVoidType: intentional callback pass-through
  transformChunk?: (chunk: StreamChunk) => StreamChunk | null | void;

  /** Return a chunk to emit for the error, or nothing. */
  // biome-ignore lint/suspicious/noConfusingVoidType: intentional callback pass-through
  onError?: (error: Error) => StreamChunk | void;
}

/** Apply every `transformRequest`; each sees the previous one's result. */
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

/** Run a chunk through every `transformChunk`; `null` if one dropped it. */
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

/** The first chunk any `onError` returns for this error, or `null`. */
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

/** Logs errors and finishes to the console. */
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
