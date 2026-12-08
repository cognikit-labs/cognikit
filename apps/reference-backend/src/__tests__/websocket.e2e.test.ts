/**
 * End-to-end over WebSocket: @cognikit/core's WebSocket transport against the
 * reference backend's WebSocket endpoint (localhost only), through the same
 * public API and scenarios as the HTTP tests. Uses Node's global WebSocket
 * (Node 22+).
 */

import {
  type Message,
  type StreamChunk,
  runChat,
  streamChat,
  webSocketTransport,
} from '@cognikit/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// The chat store is internal to core (it powers useChat), so it's imported from source.
import { createChatStore } from '../../../../packages/core/src/react/chat-store.js';
import { type RunningServer, startServer } from '../server.js';

let server: RunningServer;

beforeAll(async () => {
  server = await startServer({ delayMs: 5 });
});

afterAll(async () => {
  await server.close();
});

const at = (scenario: string) => `${server.wsUrl}?scenario=${scenario}`;
const user = (content: string, id = 'u1'): Message => ({ id, role: 'user', content });

async function collect(options: Parameters<typeof streamChat>[0]): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = [];
  for await (const chunk of streamChat(options)) chunks.push(chunk);
  return chunks;
}

async function waitFor(check: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe.skipIf(typeof WebSocket === 'undefined')('over WebSocket', () => {
  it('streams and assembles the reply, picked by the ws:// URL', async () => {
    const reply = await runChat({ api: at('echo'), messages: [user('hi there')] }).done;
    expect(reply.message.content).toBe('You said: hi there — héllo 👋');
    expect(reply.usage).toEqual({ promptTokens: 5, completionTokens: 9, totalTokens: 14 });
  });

  it('sends the protocol request body', async () => {
    await runChat({ api: at('echo'), messages: [user('hi')], maxTokens: 50 }).done;
    expect(server.stats.lastBody).toEqual({
      messages: [{ id: 'u1', role: 'user', content: 'hi' }],
      stream: true,
      maxTokens: 50,
    });
  });

  it('runs requests one after another on one connection', async () => {
    const transport = webSocketTransport();
    const before = server.stats.connections;
    for (const text of ['one', 'two', 'three']) {
      const reply = await runChat({ api: at('echo'), transport, messages: [user(text)] }).done;
      expect(reply.message.content).toContain(`You said: ${text}`);
    }
    expect(server.stats.connections - before).toBe(1);
  });

  it('runs concurrent requests on one connection without mixing them up', async () => {
    const transport = webSocketTransport();
    const before = server.stats.connections;
    const replies = await Promise.all(
      ['alpha', 'beta', 'gamma'].map(
        (text) => runChat({ api: at('echo'), transport, messages: [user(text)] }).done,
      ),
    );
    expect(replies.map((r) => r.message.content)).toEqual([
      'You said: alpha — héllo 👋',
      'You said: beta — héllo 👋',
      'You said: gamma — héllo 👋',
    ]);
    expect(server.stats.connections - before).toBe(1);
  });

  it('completes a two-turn tool-call round trip', async () => {
    const transport = webSocketTransport();
    const first = await runChat({
      api: at('tools'),
      transport,
      messages: [user("What's the weather in Tokyo?")],
    }).done;
    expect(first.finishReason).toBe('tool-calls');
    const call = first.message.toolCalls?.[0];
    expect(call?.function).toEqual({ name: 'get_weather', arguments: '{"city":"Tokyo"}' });

    const second = await runChat({
      api: at('tools'),
      transport,
      messages: [
        user("What's the weather in Tokyo?"),
        first.message,
        {
          id: 't1',
          role: 'tool',
          content: '',
          toolResults: [{ toolCallId: 'call_1', toolName: 'get_weather', result: { temp: 21 } }],
        },
      ],
    }).done;
    expect(second.message.content).toBe('The tool returned {"temp":21}.');
  });

  it('retries when the connection drops before output, then succeeds', async () => {
    const chunks = await collect({
      api: at('flaky'),
      transport: webSocketTransport(),
      messages: [user('again')],
      retry: { maxRetries: 2, initialDelay: 1 },
    });
    expect(chunks[0]).toMatchObject({ type: 'metadata', metadata: { event: 'retry' } });
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' });
  });

  it('passes a backend error chunk through', async () => {
    const chunks = await collect({
      api: at('error'),
      transport: webSocketTransport(),
      messages: [user('x')],
    });
    expect(chunks.at(-1)).toEqual({
      type: 'error',
      error: 'The model backend failed',
      code: 'BACKEND_ERROR',
    });
  });

  it('reports off-spec output as INVALID_CHUNK', async () => {
    const chunks = await collect({
      api: at('invalid'),
      transport: webSocketTransport(),
      messages: [user('x')],
    });
    expect(chunks[0]).toMatchObject({ type: 'error', code: 'INVALID_CHUNK' });
  });

  it('stop sends cancel; the backend stops and the connection stays open', async () => {
    const transport = webSocketTransport();
    const disconnects = server.stats.disconnects;
    const connections = server.stats.connections;
    const controller = new AbortController();
    const chunks: StreamChunk[] = [];
    for await (const chunk of streamChat({
      api: at('slow'),
      transport,
      messages: [user('count')],
      abortSignal: controller.signal,
    })) {
      chunks.push(chunk);
      if (chunks.length === 3) controller.abort();
    }
    expect(chunks.at(-1)).toMatchObject({ type: 'error', code: 'ABORTED' });
    await waitFor(() => server.stats.disconnects === disconnects + 1);

    // The same connection serves the next request.
    const reply = await runChat({ api: at('slow'), transport, messages: [user('x')], timeout: 0 });
    reply.abort();
    await reply.done.catch(() => {});
    expect(server.stats.connections - connections).toBe(1);
  });

  it('gives up on a silent backend and cancels the request', async () => {
    const disconnects = server.stats.disconnects;
    const chunks = await collect({
      api: at('stall'),
      transport: webSocketTransport(),
      messages: [user('x')],
      timeout: 100,
    });
    expect(chunks.map((c) => c.type)).toEqual(['text-delta', 'error']);
    expect(chunks[1]).toMatchObject({ code: 'STREAM_INTERRUPTED' });
    await waitFor(() => server.stats.disconnects === disconnects + 1);
  });

  it('drives the useChat store, including a browser-side tool', async () => {
    const transport = webSocketTransport();
    const chat = createChatStore(() => ({
      api: at('tools'),
      transport,
      onToolCall: () => ({ temp: 18 }),
    }));
    await chat.send("What's the weather in Oslo?");

    const { messages, status } = chat.getSnapshot();
    expect(status).toBe('done');
    expect(messages.at(-1)?.content).toBe('The tool returned {"temp":18}.');
  });
});
