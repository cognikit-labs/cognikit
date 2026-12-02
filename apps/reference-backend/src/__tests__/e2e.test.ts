/**
 * End-to-end: @cognikit/core against a real protocol backend over real HTTP
 * (localhost only). Each scenario of the reference backend is exercised
 * through the public API.
 */

import { type Message, type StreamChunk, chatMachine, runChat, streamChat } from '@cognikit/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import { type RunningServer, startServer } from '../server.js';

let server: RunningServer;

beforeAll(async () => {
  server = await startServer({ delayMs: 5 });
});

afterAll(async () => {
  await server.close();
});

const at = (scenario: string, base = server.url) => `${base}?scenario=${scenario}`;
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

describe('streaming text', () => {
  it('streams and assembles the reply, including unicode and usage', async () => {
    const reply = await runChat({ api: at('echo'), messages: [user('hi there')] }).done;
    expect(reply.message.content).toBe('You said: hi there — héllo 👋');
    expect(reply.finishReason).toBe('stop');
    expect(reply.usage).toEqual({ promptTokens: 5, completionTokens: 9, totalTokens: 14 });
  });

  it('sends the protocol request body', async () => {
    await runChat({
      api: at('echo'),
      messages: [{ ...user('hi'), createdAt: new Date('2026-01-01T00:00:00Z') }],
      maxTokens: 50,
      toolChoice: 'auto',
      tools: [{ name: 'get_weather', description: 'Weather', parameters: { type: 'object' } }],
    }).done;

    expect(server.stats.lastBody).toEqual({
      messages: [{ id: 'u1', role: 'user', content: 'hi', createdAt: '2026-01-01T00:00:00.000Z' }],
      stream: true,
      maxTokens: 50,
      toolChoice: 'auto',
      tools: [{ name: 'get_weather', description: 'Weather', parameters: { type: 'object' } }],
    });
  });

  it('decodes a non-streaming reply', async () => {
    const reply = await runChat({ api: at('echo'), messages: [user('plain')], stream: false }).done;
    expect(reply.message.content).toBe('You said: plain');
    expect(reply.usage?.totalTokens).toBe(9);
  });

  it('uses a custom fetch', async () => {
    let calls = 0;
    const counting: typeof fetch = (input, init) => {
      calls++;
      return fetch(input, init);
    };
    await runChat({ api: at('echo'), messages: [user('x')], fetch: counting }).done;
    expect(calls).toBe(1);
  });
});

describe('tool calls and reasoning', () => {
  it('completes a two-turn tool-call round trip', async () => {
    const messages: Message[] = [user("What's the weather in Zürich?")];

    const first = await runChat({ api: at('tools'), messages }).done;
    expect(first.finishReason).toBe('tool-calls');
    const call = first.message.toolCalls?.[0];
    expect(call?.function.name).toBe('get_weather');
    expect(JSON.parse(call?.function.arguments ?? '')).toEqual({ city: 'Zürich' });

    messages.push(first.message, {
      id: 't1',
      role: 'tool',
      content: '',
      toolResults: [{ toolCallId: call?.id ?? '', toolName: 'get_weather', result: { tempC: 18 } }],
    });
    const second = await runChat({ api: at('tools'), messages }).done;
    expect(second.message.content).toBe('The tool returned {"tempC":18}.');
    expect(second.finishReason).toBe('stop');
  });

  it('keeps reasoning blocks with their signature', async () => {
    const reply = await runChat({ api: at('reasoning'), messages: [user('q')] }).done;
    expect(reply.message.reasoning).toEqual([
      { text: 'The user wants a short answer.', signature: 'sig-abc' },
    ]);
    expect(reply.message.content).toBe('Here is a short answer.');
  });
});

describe('errors and retries', () => {
  it('retries a 503 with Retry-After and then succeeds', async () => {
    const own = await startServer({ delayMs: 5 });
    try {
      const reply = await runChat({
        api: at('flaky', own.url),
        messages: [user('again')],
        retry: { initialDelay: 1 },
      }).done;
      expect(own.stats.requests).toBe(2);
      expect(reply.message.content).toBe('Recovered after a retry. You said: again');
    } finally {
      await own.close();
    }
  });

  it('does not retry a 404, and reports it', async () => {
    const chunks = await collect({ api: `${server.url}/missing`, messages: [user('x')] });
    expect(chunks.at(-1)).toEqual(
      expect.objectContaining({
        type: 'error',
        code: 'STREAM_ERROR',
        error: expect.stringContaining('404'),
      }),
    );
  });

  it('passes a backend error chunk through, and runChat rejects with it', async () => {
    const chunks = await collect({ api: at('error'), messages: [user('x')] });
    expect(chunks.at(-1)).toEqual({
      type: 'error',
      error: 'The model backend failed',
      code: 'BACKEND_ERROR',
    });
    await expect(runChat({ api: at('error'), messages: [user('x')] }).done).rejects.toThrow(
      'The model backend failed',
    );
  });

  it('reports off-spec backend output as INVALID_CHUNK', async () => {
    const chunks = await collect({ api: at('invalid'), messages: [user('x')] });
    expect(chunks[0]).toEqual(
      expect.objectContaining({
        code: 'INVALID_CHUNK',
        error: expect.stringContaining('"textDelta"'),
      }),
    );
  });
});

describe('stopping and timeouts', () => {
  it('stop closes the connection, and the backend sees the disconnect', async () => {
    const before = server.stats.disconnects;
    const { abort, done } = runChat({ api: at('slow'), messages: [user('x')] });
    setTimeout(abort, 100);
    await expect(done).rejects.toThrow('Request aborted');
    await waitFor(() => server.stats.disconnects === before + 1);
  });

  it('gives up on a silent backend and closes the connection', async () => {
    const before = server.stats.disconnects;
    const chunks = await collect({ api: at('stall'), messages: [user('x')], timeout: 150 });
    expect(chunks[0]).toEqual({ type: 'text-delta', textDelta: 'Starting… ' });
    expect(chunks.at(-1)).toEqual(
      expect.objectContaining({
        code: 'STREAM_INTERRUPTED',
        error: expect.stringContaining('Timed out'),
      }),
    );
    await waitFor(() => server.stats.disconnects === before + 1);
  });

  it('keep-alive comments keep a long pause from timing out', async () => {
    // Total pause ≈ 50 ms of comments, each 5 ms apart; timeout is 30 ms.
    const reply = await runChat({ api: at('keepalive'), messages: [user('x')], timeout: 30 }).done;
    expect(reply.message.content).toBe('Done thinking.');
  });
});

describe('chatMachine over HTTP', () => {
  it('holds a multi-turn conversation driven by streamChat', async () => {
    const actor = createActor(chatMachine).start();

    for (const [i, text] of ['first', 'second'].entries()) {
      const { messages } = actor.getSnapshot().context;
      actor.send({ type: 'SEND', messages: [...messages, user(text, `u${i}`)] });
      for await (const chunk of streamChat({
        api: at('echo'),
        messages: actor.getSnapshot().context.messages,
      })) {
        actor.send({ type: 'CHUNK', chunk });
      }
      actor.send({ type: 'DONE' });
    }

    const { messages } = actor.getSnapshot().context;
    expect(actor.getSnapshot().value).toBe('done');
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(messages[3].content).toBe('You said: second — héllo 👋');
    // The second request carried the whole conversation.
    expect((server.stats.lastBody as { messages: unknown[] }).messages).toHaveLength(3);
  });
});
