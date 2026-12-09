/**
 * WebSocket transport. Requests share one socket per URL and are matched to
 * replies by `requestId`:
 *
 *   client → `{"type":"request","requestId":"r1", …request body}`
 *   server → `{"requestId":"r1","type":"text-delta","textDelta":"Hi"}` (any chunk)
 *   server → `{"requestId":"r1","type":"finish","finishReason":"stop"}` (ends r1)
 *   client → `{"type":"cancel","requestId":"r1"}` (on stop)
 *
 * A request ends at a `finish` chunk without `index`, an `error` chunk, or a
 * `{"type":"done"}` frame (for several choices). See docs/protocol.md.
 */

import { generateId } from '../id.js';
import type { StreamChunk } from '../types.js';
import { decodeChunkPayload } from './protocol.js';
import type { Transport, TransportRequest } from './transport.js';

/** The parts of the standard `WebSocket` this transport uses. */
export interface WebSocketLike {
  readonly readyState: number;
  binaryType?: string;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(
    type: 'close',
    listener: (event: { code: number; reason: string }) => void,
  ): void;
  addEventListener(type: 'error', listener: (event: unknown) => void): void;
}

/** A `WebSocket` constructor: the global one, or e.g. the `ws` package on Node 18–20. */
export type WebSocketConstructor = new (
  url: string,
  protocols?: string | string[],
) => WebSocketLike;

export interface WebSocketTransportOptions {
  /**
   * The URL to connect to. Default: the request's `api`. A function runs on
   * every (re)connect, e.g. to put a fresh auth token in the query string
   * (browsers can't send headers on a WebSocket).
   */
  url?: string | ((api: string) => string | Promise<string>);
  /** WebSocket subprotocols. */
  protocols?: string | string[];
  /** `WebSocket` implementation. Default: `globalThis.WebSocket`. */
  WebSocket?: WebSocketConstructor;
  /**
   * Build the request frame. Default:
   * `JSON.stringify({ ...body, type: 'request', requestId })`.
   */
  encode?: (request: { requestId: string; body: Record<string, unknown> }) => string;
  /**
   * Turn one parsed server message into chunks, for a backend whose messages
   * aren't CogniKit chunks. Default: decode it as a CogniKit chunk. With a
   * custom `decode`, a request ends when it returns an `error` chunk or a
   * `finish` chunk without `index`.
   */
  decode?: (message: unknown) => StreamChunk[];
  /** Close the socket after this many ms with no request in flight. Default 30000; 0 closes at once. */
  idleTimeout?: number;
}

const OPEN = 1;
const DEFAULT_IDLE_TIMEOUT = 30_000;

/** True for `ws://` and `wss://` URLs. */
export function isWebSocketUrl(url: string): boolean {
  return /^wss?:\/\//i.test(url);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Close codes that mean "don't try again": policy violation, unsupported data, 4000–4499. */
function isFatalClose(code: number): boolean {
  return code === 1003 || code === 1008 || (code >= 4000 && code < 4500);
}

function closeError(code: number, reason: string): Error {
  return Object.assign(new Error(`WebSocket closed (code ${code}${reason ? `: ${reason}` : ''})`), {
    closeCode: code,
    ...(isFatalClose(code) ? { retryable: false } : {}),
  });
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}

/** The text of a WebSocket message, or `undefined` if it isn't text or bytes. */
export function frameText(data: unknown): string | undefined {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  if (ArrayBuffer.isView(data)) return new TextDecoder().decode(data);
  return undefined;
}

/** One in-flight request on a connection. */
interface Pending {
  deliver(chunks: StreamChunk[], end: boolean): void;
  fail(error: Error): void;
  ended: boolean;
}

/** One socket and the requests sharing it. */
interface Connection {
  readonly closed: boolean;
  /** Send now if open, else when the socket opens. */
  sendRequest(requestId: string, frame: string): void;
  add(requestId: string, pending: Pending): void;
  /** Forget a request; tell the server to stop it if it was still running. */
  remove(requestId: string, cancel: boolean): void;
}

function createConnection(
  Ctor: WebSocketConstructor,
  url: string,
  options: WebSocketTransportOptions,
  onClosed: () => void,
): Connection {
  const requests = new Map<string, Pending>();
  /** Request frames waiting for the socket to open. */
  const outbox = new Map<string, string>();
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  let socket: WebSocketLike;
  try {
    socket = new Ctor(url, options.protocols);
  } catch (err) {
    // A malformed URL or protocol list: retrying won't help.
    throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
      retryable: false,
    });
  }
  socket.binaryType = 'arraybuffer';
  socket.addEventListener('open', () => {
    for (const frame of outbox.values()) socket.send(frame);
    outbox.clear();
  });
  socket.addEventListener('message', (event) => receive(event.data));
  socket.addEventListener('close', (event) => {
    closed = true;
    clearTimeout(idleTimer);
    onClosed();
    const error = closeError(event.code, event.reason);
    for (const pending of requests.values()) {
      if (!pending.ended) pending.fail(error);
    }
  });
  // A failed connection is followed by `close`, which reports it.
  socket.addEventListener('error', () => {});

  function scheduleIdleClose(): void {
    const ms = options.idleTimeout ?? DEFAULT_IDLE_TIMEOUT;
    const close = () => socket.close(1000, 'idle');
    if (ms <= 0) {
      close();
      return;
    }
    idleTimer = setTimeout(close, ms);
    // Don't keep a Node process alive just for an idle socket.
    (idleTimer as { unref?: () => void }).unref?.();
  }

  /** The request a frame belongs to: by id, or the oldest one if the frame has no id. */
  function route(requestId: string | undefined): Pending | undefined {
    if (requestId !== undefined) return requests.get(requestId);
    for (const pending of requests.values()) {
      if (!pending.ended) return pending;
    }
    return undefined;
  }

  function receive(data: unknown): void {
    const text = frameText(data);
    if (text === undefined) return;

    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      route(undefined)?.deliver(
        [
          {
            type: 'error',
            error: `Invalid JSON from backend: ${text.slice(0, 100)}`,
            code: 'PARSE_ERROR',
          },
        ],
        false,
      );
      return;
    }

    const requestId =
      isObject(message) && typeof message.requestId === 'string' ? message.requestId : undefined;
    const pending = route(requestId);
    if (!pending) return; // a late frame for a request that already ended

    if (options.decode) {
      const chunks = options.decode(message);
      pending.deliver(chunks, chunks.some(endsRequest));
      return;
    }
    if (!isObject(message)) {
      pending.deliver(
        [
          {
            type: 'error',
            error: `Invalid chunk from backend: expected a JSON object — ${text.slice(0, 100)}`,
            code: 'INVALID_CHUNK',
          },
        ],
        false,
      );
      return;
    }
    if (message.type === 'done') {
      pending.deliver([], true);
      return;
    }
    const end =
      message.type === 'error' || (message.type === 'finish' && typeof message.index !== 'number');
    pending.deliver(decodeChunkPayload(message, text), end);
  }

  return {
    get closed() {
      return closed;
    },
    sendRequest(requestId, frame) {
      if (socket.readyState === OPEN) socket.send(frame);
      else outbox.set(requestId, frame);
    },
    add(requestId, pending) {
      clearTimeout(idleTimer);
      requests.set(requestId, pending);
    },
    remove(requestId, cancel) {
      requests.delete(requestId);
      const queued = outbox.delete(requestId);
      if (cancel && !queued && !closed && socket.readyState === OPEN) {
        socket.send(JSON.stringify({ type: 'cancel', requestId }));
      }
      if (requests.size === 0 && !closed) scheduleIdleClose();
    },
  };
}

function endsRequest(chunk: StreamChunk): boolean {
  return chunk.type === 'error' || (chunk.type === 'finish' && chunk.index === undefined);
}

/**
 * A transport that talks to the backend over WebSocket. Create it once
 * (module scope, or `useMemo`) so requests share the connection.
 *
 * @example
 * ```ts
 * const transport = webSocketTransport({ url: () => `wss://api.example.com/chat?token=${getToken()}` });
 * useChat({ api: 'wss://api.example.com/chat', transport });
 * ```
 */
export function webSocketTransport(options: WebSocketTransportOptions = {}): Transport {
  const connections = new Map<string, Promise<Connection>>();

  function connect(api: string): Promise<Connection> {
    let connection = connections.get(api);
    if (!connection) {
      connection = (async () => {
        const Ctor =
          options.WebSocket ?? (globalThis as { WebSocket?: WebSocketConstructor }).WebSocket;
        if (!Ctor) {
          throw Object.assign(
            new Error(
              'No WebSocket implementation found: pass webSocketTransport({ WebSocket }) (e.g. the `ws` package on Node 18–20)',
            ),
            { retryable: false },
          );
        }
        const url =
          typeof options.url === 'function' ? await options.url(api) : (options.url ?? api);
        return createConnection(Ctor, url, options, () => {
          if (connections.get(api) === connection) connections.delete(api);
        });
      })();
      connection.catch(() => connections.delete(api));
      connections.set(api, connection);
    }
    return connection;
  }

  return {
    async *send(request: TransportRequest) {
      const { signal } = request;
      if (signal.aborted) throw abortError(signal);

      const queue: StreamChunk[] = [];
      let failure: unknown;
      let wake: (() => void) | undefined;
      const pending: Pending = {
        ended: false,
        deliver(chunks, end) {
          request.onActivity();
          queue.push(...chunks);
          if (end) pending.ended = true;
          wake?.();
        },
        fail(error) {
          failure ??= error;
          wake?.();
        },
      };
      let aborted = false;
      const onAbort = () => {
        aborted = true;
        wake?.();
      };
      signal.addEventListener('abort', onAbort, { once: true });

      const requestId = generateId();
      let connection: Connection | undefined;
      try {
        connection = await connect(request.url);
        if (connection.closed) {
          // Closed between lookup and use; the next attempt reconnects.
          throw new Error('WebSocket closed before the request was sent');
        }
        connection.add(requestId, pending);
        const frame = options.encode
          ? options.encode({ requestId, body: request.body })
          : JSON.stringify({ ...request.body, type: 'request', requestId });
        connection.sendRequest(requestId, frame);

        while (true) {
          // Stop takes effect at once; a closed socket only after what arrived before it.
          if (aborted) throw abortError(signal);
          const chunk = queue.shift();
          if (chunk) {
            yield chunk;
            continue;
          }
          if (failure !== undefined) throw failure;
          if (pending.ended) return;
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          wake = undefined;
        }
      } finally {
        signal.removeEventListener('abort', onAbort);
        connection?.remove(requestId, !pending.ended);
      }
    },
  };
}

let shared: Transport | undefined;

/** The transport used for `ws://`/`wss://` URLs when no `transport` option is given. */
export function defaultWebSocketTransport(): Transport {
  shared ??= webSocketTransport();
  return shared;
}
