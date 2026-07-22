import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDedupCache } from '../dedup.js';
import { authMiddleware } from '../middleware.js';
import { runChat, streamChat } from '../stream/pipeline.js';
import type { StreamChunk } from '../types.js';

describe('streamChat', () => {
  it('accepts valid options without throwing synchronously', () => {
    const generator = streamChat({
      api: 'https://httpstat.us/200',
      messages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
      model: 'test-model',
      temperature: 0.7,
      maxTokens: 100,
      retry: false,
    });
    expect(generator).toBeDefined();
    expect(generator[Symbol.asyncIterator]).toBeDefined();
  });

  it('accepts tools in options', () => {
    const generator = streamChat({
      api: 'https://httpstat.us/200',
      messages: [{ id: '1', role: 'user', content: 'What is the weather?' }],
      tools: [
        {
          name: 'get_weather',
          description: 'Get the current weather',
          execute: async (_args) => ({ temp: 22 }),
        },
      ],
      retry: false,
    });
    expect(generator).toBeDefined();
  });

  it('accepts custom headers', () => {
    const generator = streamChat({
      api: 'https://httpstat.us/200',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      headers: {
        Authorization: 'Bearer test-token',
        'X-Custom': 'value',
      },
      retry: false,
    });
    expect(generator).toBeDefined();
  });

  it('accepts middleware array', () => {
    const generator = streamChat({
      api: 'https://httpstat.us/200',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      middleware: [{ name: 'test' }],
      retry: false,
    });
    expect(generator).toBeDefined();
  });

  it('accepts dedup cache', () => {
    const generator = streamChat({
      api: 'https://httpstat.us/200',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      dedupCache: createDedupCache(),
      retry: false,
    });
    expect(generator).toBeDefined();
  });
});

describe('streamChat chunk type safety', () => {
  it('FinishChunk has finishReason', () => {
    const chunk: StreamChunk = {
      type: 'finish',
      finishReason: 'stop',
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    };
    if (chunk.type === 'finish') {
      expect(chunk.finishReason).toBe('stop');
      expect(chunk.usage?.totalTokens).toBe(15);
    }
  });

  it('TextDeltaChunk has textDelta', () => {
    const chunk: StreamChunk = {
      type: 'text-delta',
      textDelta: 'Hello world',
    };
    if (chunk.type === 'text-delta') {
      expect(chunk.textDelta).toBe('Hello world');
    }
  });
});

// ---------------------------------------------------------------------------
// runChat
// ---------------------------------------------------------------------------

function createSSEResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const sse = chunks.map((c) => `data: ${c}\n\n`).join('');
  let cancelled = false;

  return {
    ok: true,
    status: 200,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sse));
        if (!cancelled) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    }),
  } as Response;
}

function createErrorResponse(status: number): Response {
  return {
    ok: false,
    status,
    statusText: status === 429 ? 'Too Many Requests' : 'Internal Server Error',
    text: async () => `Error ${status}`,
  } as Response;
}

describe('runChat', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', {
      randomUUID: () => 'mock-uuid',
    });
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts immediately and calls onChunk for each text-delta', async () => {
    const onChunk = vi.fn();
    vi.mocked(fetch).mockResolvedValue(
      createSSEResponse([
        '{"type":"text-delta","textDelta":"Hello"}',
        '{"type":"text-delta","textDelta":" World"}',
        '{"type":"finish","finishReason":"stop","usage":{"promptTokens":5,"completionTokens":2,"totalTokens":7}}',
      ]),
    );

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      onChunk,
    });

    await done;

    expect(onChunk).toHaveBeenCalledTimes(3);
    expect(onChunk).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'text-delta', textDelta: 'Hello' }),
    );
  });

  it('onFinish receives assembled message with full text', async () => {
    const onFinish = vi.fn();
    vi.mocked(fetch).mockResolvedValue(
      createSSEResponse([
        '{"type":"text-delta","textDelta":"Hello"}',
        '{"type":"text-delta","textDelta":" World"}',
        '{"type":"finish","finishReason":"stop"}',
      ]),
    );

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      onFinish,
    });

    await done;

    expect(onFinish).toHaveBeenCalledTimes(1);
    const response = onFinish.mock.calls[0][0];
    expect(response.message.content).toBe('Hello World');
    expect(response.message.role).toBe('assistant');
    expect(response.finishReason).toBe('stop');
  });

  it('done resolves with ChatResponse containing assembled message', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createSSEResponse([
        '{"type":"text-delta","textDelta":"Hi"}',
        '{"type":"finish","finishReason":"length","usage":{"promptTokens":1,"completionTokens":1,"totalTokens":2}}',
      ]),
    );

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
    });

    const response = await done;
    expect(response.message.content).toBe('Hi');
    expect(response.finishReason).toBe('length');
    expect(response.usage).toEqual({
      promptTokens: 1,
      completionTokens: 1,
      totalTokens: 2,
    });
  });

  it('abort() is callable and stops the stream', async () => {
    const onError = vi.fn();

    const { abort, done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      onError,
      retry: false,
    });

    abort();

    await expect(done).rejects.toThrow();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('passes headers and body to fetch correctly', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        createSSEResponse([
          '{"type":"text-delta","textDelta":"Hi"}',
          '{"type":"finish","finishReason":"stop"}',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      model: 'gpt-4o',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      headers: { 'X-Custom': 'value' },
      temperature: 0.7,
      maxTokens: 100,
    });

    await done;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.com/chat');
    expect(init.headers['X-Custom']).toBe('value');
    expect(init.method).toBe('POST');

    const body = JSON.parse(init.body);
    expect(body.model).toBe('gpt-4o');
    expect(body.temperature).toBe(0.7);
    expect(body.max_tokens).toBe(100);
    expect(body.stream).toBe(true);
  });

  it('preserves Content-Type header when auth middleware is used', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        createSSEResponse([
          '{"type":"text-delta","textDelta":"Hi"}',
          '{"type":"finish","finishReason":"stop"}',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      middleware: [authMiddleware('my-token')],
    });

    await done;

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.headers.Accept).toBe('text/event-stream');
    expect(init.headers.Authorization).toBe('Bearer my-token');
  });

  it('calls onError and rejects done on HTTP error', async () => {
    vi.mocked(fetch).mockResolvedValue(createErrorResponse(500));

    const onError = vi.fn();
    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      retry: false,
      onError,
    });

    await expect(done).rejects.toThrow();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('respects external abortSignal when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    const onError = vi.fn();
    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      abortSignal: controller.signal,
      onError,
    });

    await expect(done).rejects.toThrow();
  });

  it('abort() cancels mid-stream read', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode('data: {"type":"text-delta","textDelta":"Hello"}\n\n'),
          );
        },
      }),
    } as Response);

    const abortRef: { fn: (() => void) | undefined } = { fn: undefined };
    const onChunk = vi.fn(() => abortRef.fn?.());

    const onError = vi.fn();
    const { abort, done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      onChunk,
      onError,
    });
    abortRef.fn = abort;

    await expect(done).rejects.toThrow();
    expect(onChunk).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
