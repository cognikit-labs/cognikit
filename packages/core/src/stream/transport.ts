/**
 * Transports carry one request to the backend and yield its reply as
 * `StreamChunk`s. The pipeline (retry, timeout, middleware, assembly) sits
 * above them and doesn't care which one is used. `httpTransport` is the
 * default; `webSocketTransport` (./websocket.ts) is the other built-in one.
 */

import type { StreamChunk } from '../types.js';
import { readStreamChunks } from './chunk-decoder.js';
import { decodeResponse } from './protocol.js';
import { errorFromResponse } from './retry.js';

/** One request, as the pipeline hands it to a transport. */
export interface TransportRequest {
  /** The backend URL, after request middleware. */
  url: string;
  /** The request body (CogniKit protocol), after request middleware. */
  body: Record<string, unknown>;
  /** The `fetch` init after request middleware: method, headers, credentials, serialized body. */
  init: RequestInit;
  /** Aborted on stop or on the silence timeout. The transport must stop and throw. */
  signal: AbortSignal;
  /** Call whenever data arrives from the backend; restarts the silence timer. */
  onActivity(): void;
}

/**
 * How a request reaches the backend. `send` yields the reply's chunks and
 * returns when the reply is complete. Throw to fail the attempt: an error
 * with `retryable: false` (or a 4xx `status`) is never retried.
 */
export interface Transport {
  send(request: TransportRequest): AsyncIterable<StreamChunk>;
}

async function validateResponse(response: Response): Promise<void> {
  if (response.ok) return;
  const body = await response.text().catch(() => '<unreadable>');
  if (response.status >= 400 && response.status < 500 && response.status !== 429) {
    throw Object.assign(
      new Error(`HTTP ${response.status}: ${response.statusText} — ${body.slice(0, 200)}`),
      { status: response.status, retryable: false },
    );
  }
  throw errorFromResponse(response, body);
}

/**
 * The default transport: a POST answered with Server-Sent Events, or with
 * one JSON body when the request has `stream: false`.
 */
export function httpTransport(fetchImpl?: typeof fetch): Transport {
  return {
    async *send({ url, body, init, signal, onActivity }) {
      const response = await (fetchImpl ?? fetch)(url, { ...init, signal });
      await validateResponse(response);

      if (body.stream === false) {
        // Same chunks as a stream would give, all at once.
        const json = (await response.json()) as Record<string, unknown>;
        yield* decodeResponse(json);
        return;
      }

      if (!response.body) {
        throw new Error('Response body is empty — expected a ReadableStream');
      }

      // Every network read restarts the silence timer.
      const watched = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(bytes, controller) {
            onActivity();
            controller.enqueue(bytes);
          },
        }),
        { signal },
      );
      yield* readStreamChunks(watched, signal);
    },
  };
}
