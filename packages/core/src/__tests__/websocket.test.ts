import { afterEach, describe, expect, it, vi } from 'vitest';
import { runChat, streamChat } from '../stream/pipeline.js';
import type { StreamPipelineOptions } from '../stream/pipeline.js';
import { isWebSocketUrl, webSocketTransport } from '../stream/websocket.js';
import type { StreamChunk } from '../types.js';

type Frame = Record<string, unknown>;
type Listener = (event: never) => void;

/**
 * An in-memory WebSocket. It opens on the next tick; every frame the client
 * sends goes to `FakeSocket.server`, which replies with `socket.reply(…)`.
 */
class FakeSocket {
  static instances: FakeSocket[] = [];
  static server: (socket: FakeSocket, frame: Frame) => void = () => {};
  static failOpen: number | undefined;

  readyState = 0;
  binaryType = 'blob';
  sent: Frame[] = [];
  closedWith: number | undefined;
  private listeners = new Map<string, Listener[]>();

  constructor(
    readonly url: string,
    readonly protocols?: string | string[],
  ) {
    FakeSocket.instances.push(this);
    setTimeout(() => {
      if (FakeSocket.failOpen !== undefined) {
        this.emit('error', {});
        this.serverClose(FakeSocket.failOpen);
        return;
      }
      this.readyState = 1;
      this.emit('open', {});
    }, 0);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string): void {
    const frame = JSON.parse(data) as Frame;
    this.sent.push(frame);
    queueMicrotask(() => FakeSocket.server(this, frame));
  }

  close(code = 1000): void {
    this.closedWith = code;
    this.serverClose(code);
  }

  /** Server → client frame. Objects are sent as JSON, strings as-is. */
  reply(message: unknown): void {
    const data = typeof message === 'string' ? message : JSON.stringify(message);
    this.emit('message', { data });
  }

  serverClose(code: number, reason = ''): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close', { code, reason });
  }

  private emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? [])
      (listener as (e: unknown) => void)(event);
  }
}

/** Reply to every request with these chunks, tagged with its requestId. */
function replyWith(...chunks: Frame[]) {
  return (socket: FakeSocket, frame: Frame) => {
    if (frame.type !== 'request') return;
    for (const chunk of chunks) socket.reply({ ...chunk, requestId: frame.requestId });
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function collect(options: Partial<StreamPipelineOptions>): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = [];
  for await (const chunk of streamChat({
    api: 'wss://backend.test/chat',
    messages: [{ id: '1', role: 'user', content: 'Hi' }],
    retry: false,
    ...options,
  })) {
    chunks.push(chunk);
  }
  return chunks;
}

let urlCounter = 0;
/** A fresh transport (and URL) per test, so connections never leak between tests. */
function setup(options: Parameters<typeof webSocketTransport>[0] = {}) {
  return {
    api: `wss://backend.test/chat-${++urlCounter}`,
    transport: webSocketTransport({ WebSocket: FakeSocket, idleTimeout: 0, ...options }),
  };
}

afterEach(() => {
  FakeSocket.instances = [];
  FakeSocket.server = () => {};
  FakeSocket.failOpen = undefined;
  vi.unstubAllGlobals();
});

describe('isWebSocketUrl', () => {
  it('matches ws and wss only', () => {
    expect(isWebSocketUrl('ws://localhost/chat')).toBe(true);
    expect(isWebSocketUrl('WSS://api.example.com')).toBe(true);
    expect(isWebSocketUrl('https://api.example.com')).toBe(false);
    expect(isWebSocketUrl('/api/chat')).toBe(false);
  });
});

describe('webSocketTransport', () => {
  it('sends the protocol request and yields the reply until finish', async () => {
    FakeSocket.server = replyWith(
      { type: 'text-delta', textDelta: 'Hel' },
      { type: 'text-delta', textDelta: 'lo' },
      { type: 'finish', finishReason: 'stop' },
    );
    const chunks = await collect({ ...setup(), model: 'm1' });

    expect(chunks).toEqual([
      { type: 'text-delta', textDelta: 'Hel' },
      { type: 'text-delta', textDelta: 'lo' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    const [request] = FakeSocket.instances[0]?.sent ?? [];
    expect(request).toMatchObject({
      type: 'request',
      requestId: expect.any(String),
      model: 'm1',
      stream: true,
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
    });
  });

  it('is picked automatically for ws:// URLs', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    FakeSocket.server = replyWith({ type: 'finish', finishReason: 'stop' });
    const chunks = await collect({ api: `ws://auto.test/chat-${++urlCounter}` });
    expect(chunks).toEqual([{ type: 'finish', finishReason: 'stop' }]);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('runs concurrent requests over one socket, matched by requestId', async () => {
    const { api, transport } = setup({ idleTimeout: 1000 });
    const frames: Frame[] = [];
    FakeSocket.server = (socket, frame) => {
      frames.push(frame);
      if (frames.length < 2) return;
      // Interleave the two replies.
      const [a, b] = frames;
      socket.reply({ requestId: b?.requestId, type: 'text-delta', textDelta: 'B' });
      socket.reply({ requestId: a?.requestId, type: 'text-delta', textDelta: 'A' });
      socket.reply({ requestId: a?.requestId, type: 'finish', finishReason: 'stop' });
      socket.reply({ requestId: b?.requestId, type: 'finish', finishReason: 'stop' });
    };

    const text = (chunks: StreamChunk[]) =>
      chunks.map((c) => (c.type === 'text-delta' ? c.textDelta : '')).join('');
    const [a, b] = await Promise.all([collect({ api, transport }), collect({ api, transport })]);

    expect(text(a)).toBe('A');
    expect(text(b)).toBe('B');
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('reuses the open socket for the next request', async () => {
    const { api, transport } = setup({ idleTimeout: 1000 });
    FakeSocket.server = replyWith({ type: 'finish', finishReason: 'stop' });
    await collect({ api, transport });
    await collect({ api, transport });
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0]?.sent).toHaveLength(2);
  });

  it('on stop, sends cancel and ends with ABORTED', async () => {
    const { api, transport } = setup({ idleTimeout: 1000 });
    FakeSocket.server = (socket, frame) => {
      if (frame.type === 'request') {
        socket.reply({ requestId: frame.requestId, type: 'text-delta', textDelta: 'partial' });
      }
    };
    const controller = new AbortController();
    const chunks: StreamChunk[] = [];
    for await (const chunk of streamChat({
      api,
      transport,
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      abortSignal: controller.signal,
    })) {
      chunks.push(chunk);
      if (chunk.type === 'text-delta') controller.abort();
    }

    expect(chunks.at(-1)).toMatchObject({ type: 'error', code: 'ABORTED' });
    const socket = FakeSocket.instances[0];
    const request = socket?.sent[0];
    expect(socket?.sent[1]).toEqual({ type: 'cancel', requestId: request?.requestId });
    expect(socket?.readyState).toBe(1); // still open for other requests
  });

  it('retries when the socket closes before any output, on a new connection', async () => {
    const { api, transport } = setup();
    let attempts = 0;
    FakeSocket.server = (socket, frame) => {
      if (frame.type !== 'request') return;
      if (++attempts === 1) socket.serverClose(1011, 'restarting');
      else socket.reply({ requestId: frame.requestId, type: 'finish', finishReason: 'stop' });
    };
    const chunks = await collect({ api, transport, retry: { maxRetries: 2, initialDelay: 1 } });

    expect(chunks[0]).toMatchObject({ type: 'metadata', metadata: { event: 'retry' } });
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' });
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('retries when the connection cannot be opened', async () => {
    const { api, transport } = setup();
    FakeSocket.failOpen = 1006;
    FakeSocket.server = replyWith({ type: 'finish', finishReason: 'stop' });
    setTimeout(() => {
      FakeSocket.failOpen = undefined;
    }, 0);
    const chunks = await collect({ api, transport, retry: { maxRetries: 2, initialDelay: 5 } });
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' });
  });

  it('does not retry close codes that mean "go away" (4000–4499, 1008)', async () => {
    const { api, transport } = setup();
    FakeSocket.server = (socket) => socket.serverClose(4401, 'unauthorized');
    const chunks = await collect({ api, transport, retry: { maxRetries: 3, initialDelay: 1 } });

    expect(chunks).toEqual([
      {
        type: 'error',
        error: 'WebSocket closed (code 4401: unauthorized)',
        code: 'STREAM_ERROR',
      },
    ]);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('reports STREAM_INTERRUPTED when the socket closes after output', async () => {
    const { api, transport } = setup();
    FakeSocket.server = (socket, frame) => {
      if (frame.type !== 'request') return;
      socket.reply({ requestId: frame.requestId, type: 'text-delta', textDelta: 'Hi' });
      socket.serverClose(1006);
    };
    const chunks = await collect({ api, transport, retry: { maxRetries: 3, initialDelay: 1 } });

    expect(chunks.map((c) => c.type)).toEqual(['text-delta', 'error']);
    expect(chunks[1]).toMatchObject({ code: 'STREAM_INTERRUPTED' });
  });

  it('times out when the backend goes silent', async () => {
    const { api, transport } = setup();
    const chunks = await collect({ api, transport, timeout: 20 });
    expect(chunks).toEqual([expect.objectContaining({ type: 'error', code: 'TIMEOUT' })]);
  });

  it('treats any frame, even one it ignores, as activity for the timeout', async () => {
    const { api, transport } = setup();
    FakeSocket.server = (socket, frame) => {
      if (frame.type !== 'request') return;
      const id = frame.requestId;
      let beats = 0;
      const timer = setInterval(() => {
        if (++beats <= 4) return socket.reply({ requestId: id, type: 'keep-alive' });
        clearInterval(timer);
        socket.reply({ requestId: id, type: 'finish', finishReason: 'stop' });
      }, 15);
    };
    const chunks = await collect({ api, transport, timeout: 40 });
    expect(chunks).toEqual([{ type: 'finish', finishReason: 'stop' }]);
  });

  it('reports invalid frames and keeps reading', async () => {
    const { api, transport } = setup();
    FakeSocket.server = (socket, frame) => {
      if (frame.type !== 'request') return;
      socket.reply('not json');
      socket.reply({ requestId: frame.requestId, type: 'text-delta' });
      socket.reply({ requestId: frame.requestId, type: 'finish', finishReason: 'stop' });
    };
    const chunks = await collect({ api, transport });

    expect(chunks.map((c) => (c.type === 'error' ? c.code : c.type))).toEqual([
      'PARSE_ERROR',
      'INVALID_CHUNK',
      'finish',
    ]);
  });

  it('ends at an error chunk from the backend', async () => {
    const { api, transport } = setup();
    FakeSocket.server = replyWith({ type: 'error', error: 'model overloaded', code: 'OVERLOADED' });
    const chunks = await collect({ api, transport });
    expect(chunks).toEqual([{ type: 'error', error: 'model overloaded', code: 'OVERLOADED' }]);
  });

  it('waits for "done" when choices are indexed, and routes frames without requestId', async () => {
    const { api, transport } = setup();
    FakeSocket.server = (socket, frame) => {
      if (frame.type !== 'request') return;
      socket.reply({ type: 'text-delta', textDelta: 'a', index: 0 });
      socket.reply({ type: 'finish', finishReason: 'stop', index: 0 });
      socket.reply({ type: 'text-delta', textDelta: 'b', index: 1 });
      socket.reply({ type: 'finish', finishReason: 'stop', index: 1 });
      socket.reply({ type: 'done' });
    };
    const chunks = await collect({ api, transport });
    expect(chunks.filter((c) => c.type === 'finish')).toHaveLength(2);
    expect(chunks.filter((c) => c.type === 'text-delta')).toHaveLength(2);
  });

  it('supports custom encode and decode for an existing socket API', async () => {
    const { api, transport } = setup({
      encode: ({ body }) => JSON.stringify({ action: 'ask', history: body.messages }),
      decode: (message) => {
        const m = message as { event: string; token?: string };
        if (m.event === 'token') return [{ type: 'text-delta', textDelta: m.token ?? '' }];
        if (m.event === 'end') return [{ type: 'finish', finishReason: 'stop' }];
        return [];
      },
    });
    FakeSocket.server = (socket, frame) => {
      if (frame.action !== 'ask') return;
      socket.reply({ event: 'token', token: 'Hey' });
      socket.reply({ event: 'heartbeat' });
      socket.reply({ event: 'end' });
    };
    const chunks = await collect({ api, transport });

    expect(FakeSocket.instances[0]?.sent[0]).toEqual({
      action: 'ask',
      history: [{ id: '1', role: 'user', content: 'Hi' }],
    });
    expect(chunks).toEqual([
      { type: 'text-delta', textDelta: 'Hey' },
      { type: 'finish', finishReason: 'stop' },
    ]);
  });

  it('connects to the URL from the url option, resolved on connect', async () => {
    const { api, transport } = setup({ url: async (base) => `${base}?token=abc` });
    FakeSocket.server = replyWith({ type: 'finish', finishReason: 'stop' });
    await collect({ api, transport });
    expect(FakeSocket.instances[0]?.url).toBe(`${api}?token=abc`);
  });

  it('closes the socket when idle', async () => {
    const { api, transport } = setup({ idleTimeout: 10 });
    FakeSocket.server = replyWith({ type: 'finish', finishReason: 'stop' });
    await collect({ api, transport });
    expect(FakeSocket.instances[0]?.closedWith).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(FakeSocket.instances[0]?.closedWith).toBe(1000);
  });

  it('fails clearly when no WebSocket implementation exists', async () => {
    vi.stubGlobal('WebSocket', undefined);
    const chunks = await collect({
      api: 'wss://none.test/chat',
      transport: webSocketTransport(),
      retry: { maxRetries: 3, initialDelay: 1 },
    });
    expect(chunks).toEqual([
      expect.objectContaining({
        type: 'error',
        code: 'STREAM_ERROR',
        error: expect.stringContaining('No WebSocket implementation found'),
      }),
    ]);
  });

  it('works with runChat, assembling tool calls', async () => {
    const { api, transport } = setup();
    FakeSocket.server = replyWith(
      {
        type: 'tool-call',
        toolCall: { id: 't1', type: 'function', function: { name: 'f', arguments: '{"x":1}' } },
      },
      { type: 'finish', finishReason: 'tool-calls' },
    );
    const { done } = runChat({
      api,
      transport,
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
    });
    const reply = await done;
    expect(reply.finishReason).toBe('tool-calls');
    expect(reply.message.toolCalls?.[0]?.function.name).toBe('f');
    await flush();
  });
});
