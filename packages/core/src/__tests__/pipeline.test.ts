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

function createErrorResponse(status: number, headers?: Record<string, string>): Response {
  return {
    ok: false,
    status,
    statusText: status === 429 ? 'Too Many Requests' : 'Internal Server Error',
    text: async () => `Error ${status}`,
    headers: new Headers(headers),
  } as Response;
}

function createJSONResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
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

  it('accumulates reasoning-delta chunks into message.reasoning, split on signature', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createSSEResponse([
        '{"type":"reasoning-delta","textDelta":"Let me "}',
        '{"type":"reasoning-delta","textDelta":"think about this."}',
        '{"type":"reasoning-delta","textDelta":"","signature":"sig-abc"}',
        '{"type":"text-delta","textDelta":"The answer is 42."}',
        '{"type":"finish","finishReason":"stop"}',
      ]),
    );

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
    });

    const response = await done;
    expect(response.message.reasoning).toEqual([
      { text: 'Let me think about this.', signature: 'sig-abc' },
    ]);
    expect(response.message.content).toBe('The answer is 42.');
  });

  it('flushes a trailing reasoning block with no signature', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createSSEResponse([
        '{"type":"reasoning-delta","textDelta":"Thinking..."}',
        '{"type":"text-delta","textDelta":"Answer."}',
        '{"type":"finish","finishReason":"stop"}',
      ]),
    );

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
    });

    const response = await done;
    expect(response.message.reasoning).toEqual([{ text: 'Thinking...' }]);
  });

  it('leaves message.reasoning undefined when no reasoning chunks arrive', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createSSEResponse([
        '{"type":"text-delta","textDelta":"Hi"}',
        '{"type":"finish","finishReason":"stop"}',
      ]),
    );

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
    });

    const response = await done;
    expect(response.message.reasoning).toBeUndefined();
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
    expect(body.maxTokens).toBe(100);
    expect(body.stream).toBe(true);
  });

  it('forwards multi-modal content parts untouched in the request body', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        createSSEResponse([
          '{"type":"text-delta","textDelta":"I see a cat."}',
          '{"type":"finish","finishReason":"stop"}',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [
        {
          id: '1',
          role: 'user',
          content: [
            { type: 'text', text: 'What is in this image?' },
            { type: 'image', url: 'https://example.com/cat.png' },
          ],
        },
      ],
    });

    await done;

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.messages[0].content).toEqual([
      { type: 'text', text: 'What is in this image?' },
      { type: 'image', url: 'https://example.com/cat.png' },
    ]);
  });

  it('forwards a tool execution error in the request body (regression)', async () => {
    // An Error instance serializes to `{}`, so its name and message must be sent explicitly.
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        createSSEResponse([
          '{"type":"text-delta","textDelta":"Retrying..."}',
          '{"type":"finish","finishReason":"stop"}',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [
        {
          id: '1',
          role: 'tool',
          content: '',
          toolResults: [
            {
              toolCallId: 'tc-1',
              toolName: 'get_weather',
              result: null,
              error: new Error('API timeout'),
            },
          ],
        },
      ],
    });

    await done;

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.messages[0].toolResults[0]).toEqual({
      toolCallId: 'tc-1',
      toolName: 'get_weather',
      result: null,
      error: { name: 'Error', message: 'API timeout' },
    });
  });

  it('forwards generation parameters in the request body', async () => {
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
      topP: 0.9,
      stop: ['\n\n'],
      presencePenalty: 0.5,
      frequencyPenalty: 0.2,
      seed: 42,
      responseFormat: { type: 'json_object' },
      toolChoice: 'required',
    });

    await done;

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.topP).toBe(0.9);
    expect(body.stop).toEqual(['\n\n']);
    expect(body.presencePenalty).toBe(0.5);
    expect(body.frequencyPenalty).toBe(0.2);
    expect(body.seed).toBe(42);
    expect(body.responseFormat).toEqual({ type: 'json_object' });
    expect(body.toolChoice).toBe('required');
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

  it('does NOT retry a non-retryable 4xx even with retry enabled (regression)', async () => {
    // Regression test for a bug where errorFromException discarded the
    // `retryable: false` flag validateResponse attaches to non-retryable
    // 4xx errors, causing them to be retried up to maxRetries anyway.
    const fetchMock = vi.fn().mockResolvedValue(createErrorResponse(400));
    vi.stubGlobal('fetch', fetchMock);

    const onError = vi.fn();
    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      retry: { maxRetries: 3, initialDelay: 1 },
      onError,
    });

    await expect(done).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('retries a 429 using the server-provided Retry-After delay', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createErrorResponse(429, { 'retry-after': '0' }))
      .mockResolvedValueOnce(
        createSSEResponse([
          '{"type":"text-delta","textDelta":"Hi"}',
          '{"type":"finish","finishReason":"stop"}',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    const onChunk = vi.fn();
    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      retry: { maxRetries: 1, initialDelay: 1 },
      onChunk,
    });

    const response = await done;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(response.message.content).toBe('Hi');
    expect(onChunk).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'metadata',
        metadata: expect.objectContaining({ event: 'retry', retryAfterMs: 0 }),
      }),
    );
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

// ---------------------------------------------------------------------------
// Non-streaming mode (stream: false)
// ---------------------------------------------------------------------------

describe('runChat — non-streaming mode', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', { randomUUID: () => 'mock-uuid' });
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends stream:false and Accept: application/json in the request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(createJSONResponse({ message: { content: 'Hi there' } }));
    vi.stubGlobal('fetch', fetchMock);

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      stream: false,
    });

    await done;

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Accept).toBe('application/json');
    const body = JSON.parse(init.body);
    expect(body.stream).toBe(false);
  });

  it('decodes a complete JSON response into the same ChatResponse shape', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createJSONResponse({
        message: {
          content: 'Let me check.',
          toolCalls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'get_weather', arguments: '{"city":"NYC"}' },
            },
          ],
          reasoning: [{ text: 'Need the weather.', signature: 'sig' }],
        },
        finishReason: 'tool-calls',
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      }),
    );

    const response = await runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Weather in NYC?' }],
      stream: false,
    }).done;

    expect(response.message.content).toBe('Let me check.');
    expect(response.message.toolCalls?.[0].function.arguments).toBe('{"city":"NYC"}');
    expect(response.message.reasoning).toEqual([{ text: 'Need the weather.', signature: 'sig' }]);
    expect(response.finishReason).toBe('tool-calls');
    expect(response.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
  });

  it('rejects with a clear error when the body is not the CogniKit format', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createJSONResponse({ choices: [{ message: { content: 'Hi' } }] }),
    );

    await expect(
      runChat({
        api: 'https://api.example.com/chat',
        messages: [{ id: '1', role: 'user', content: 'Hi' }],
        stream: false,
      }).done,
    ).rejects.toThrow(/needs a "message" object/);
  });

  it('still retries a non-streaming request on a 5xx error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createErrorResponse(500))
      .mockResolvedValueOnce(createJSONResponse({ message: { content: 'Hi' } }));
    vi.stubGlobal('fetch', fetchMock);

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
      stream: false,
      retry: { maxRetries: 1, initialDelay: 1 },
    });

    const response = await done;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(response.message.content).toBe('Hi');
  });
});

describe('runChat — assembling the reply', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const userMessage = [{ id: '1', role: 'user' as const, content: 'Hi' }];

  it('assembles streamed tool calls from tool-call and tool-call-delta chunks', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          createSSEResponse([
            '{"type":"tool-call","toolCall":{"id":"call_a","type":"function","function":{"name":"now","arguments":""}}}',
            '{"type":"tool-call","toolCall":{"id":"call_b","type":"function","function":{"name":"search","arguments":""}}}',
            '{"type":"tool-call-delta","toolCallId":"call_b","delta":"{\\"q\\":"}',
            '{"type":"tool-call-delta","toolCallId":"call_b","delta":"\\"x\\"}"}',
            '{"type":"finish","finishReason":"tool-calls","usage":{"promptTokens":3,"completionTokens":4}}',
            '[DONE]',
          ]),
        ),
    );

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.finishReason).toBe('tool-calls');
    expect(response.message.toolCalls?.map((tc) => [tc.id, tc.function.arguments])).toEqual([
      ['call_a', '{}'],
      ['call_b', '{"q":"x"}'],
    ]);
    // totalTokens is filled in when the backend omits it.
    expect(response.usage).toEqual({ promptTokens: 3, completionTokens: 4, totalTokens: 7 });
  });

  it('does not retry (and duplicate text) after output already reached the consumer', async () => {
    const encoder = new TextEncoder();
    let sent = false;
    const interrupted = new Response(
      new ReadableStream({
        async pull(controller) {
          if (!sent) {
            sent = true;
            controller.enqueue(
              encoder.encode('data: {"type":"text-delta","textDelta":"Hello "}\n\n'),
            );
            return;
          }
          await new Promise((r) => setTimeout(r, 1));
          controller.error(new TypeError('network reset'));
        },
      }),
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(interrupted)
      .mockResolvedValueOnce(
        createSSEResponse([
          '{"type":"text-delta","textDelta":"Hello world"}',
          '{"type":"finish","finishReason":"stop"}',
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    const chunks: StreamChunk[] = [];
    for await (const chunk of streamChat({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      retry: { maxRetries: 3, initialDelay: 1 },
    })) {
      chunks.push(chunk);
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const text = chunks
      .filter((c) => c.type === 'text-delta')
      .map((c) => (c.type === 'text-delta' ? c.textDelta : ''))
      .join('');
    expect(text).toBe('Hello ');
    expect(chunks.at(-1)).toEqual(
      expect.objectContaining({ type: 'error', code: 'STREAM_INTERRUPTED' }),
    );
  });

  it('works where crypto.randomUUID is unavailable (non-secure context)', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => a.fill(7) });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          createSSEResponse([
            '{"type":"text-delta","textDelta":"ok"}',
            '{"type":"finish","finishReason":"stop"}',
          ]),
        ),
    );

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.message.content).toBe('ok');
    expect(response.id).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('streamChat — timeouts, cancellation and fetch options', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const userMessage = [{ id: '1', role: 'user' as const, content: 'Hi' }];
  const encoder = new TextEncoder();

  /** A Response that sends `first` (if any) and then stays silent until cancelled. */
  function stallingResponse(first?: string): Response {
    return new Response(
      new ReadableStream({
        start(controller) {
          if (first) controller.enqueue(encoder.encode(first));
        },
      }),
    );
  }

  async function collect(options: Parameters<typeof streamChat>[0]): Promise<StreamChunk[]> {
    const chunks: StreamChunk[] = [];
    for await (const chunk of streamChat(options)) chunks.push(chunk);
    return chunks;
  }

  it('times out a backend that never responds, retries, then reports TIMEOUT', async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const chunks = await collect({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      fetch: fetchMock as unknown as typeof fetch,
      timeout: 30,
      retry: { maxRetries: 1, initialDelay: 1 },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(chunks.at(-1)).toEqual(
      expect.objectContaining({
        type: 'error',
        code: 'TIMEOUT',
        error: expect.stringContaining('30 ms'),
      }),
    );
  });

  it('ends with STREAM_INTERRUPTED when the backend goes silent after output', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(stallingResponse('data: {"type":"text-delta","textDelta":"Hel"}\n\n'));
    const chunks = await collect({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      fetch: fetchMock,
      timeout: 30,
    });

    expect(chunks[0]).toEqual({ type: 'text-delta', textDelta: 'Hel' });
    expect(chunks.at(-1)).toEqual(
      expect.objectContaining({
        code: 'STREAM_INTERRUPTED',
        error: expect.stringContaining('Timed out'),
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not time out while the consumer is slow to read', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        createSSEResponse([
          '{"type":"text-delta","textDelta":"a"}',
          '{"type":"text-delta","textDelta":"b"}',
          '{"type":"finish","finishReason":"stop"}',
        ]),
      );
    const chunks: StreamChunk[] = [];
    for await (const chunk of streamChat({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      fetch: fetchMock,
      timeout: 30,
    })) {
      chunks.push(chunk);
      await new Promise((r) => setTimeout(r, 60)); // slower than the timeout
    }
    expect(chunks.map((c) => c.type)).toEqual(['text-delta', 'text-delta', 'finish']);
  });

  it('timeout: 0 disables the timeout', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockResolvedValue(stallingResponse());
    setTimeout(() => controller.abort(), 80);
    const chunks = await collect({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      fetch: fetchMock,
      timeout: 0,
      abortSignal: controller.signal,
    });
    expect(chunks.at(-1)).toEqual(expect.objectContaining({ code: 'ABORTED' }));
  });

  it('stops immediately when aborted during a long Retry-After wait', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockResolvedValue(createErrorResponse(503, { 'retry-after': '120' }));
    setTimeout(() => controller.abort(), 20);
    const start = Date.now();
    const chunks = await collect({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      fetch: fetchMock,
      abortSignal: controller.signal,
    });

    expect(Date.now() - start).toBeLessThan(1000);
    expect(chunks.at(-1)).toEqual(expect.objectContaining({ type: 'error', code: 'ABORTED' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports ABORTED (not STREAM_INTERRUPTED) when the caller stops mid-stream', async () => {
    const controller = new AbortController();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(stallingResponse('data: {"type":"text-delta","textDelta":"Hel"}\n\n'));
    vi.stubGlobal('fetch', fetchMock);
    setTimeout(() => controller.abort(), 20);
    const chunks = await collect({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      abortSignal: controller.signal,
    });
    expect(chunks[0]).toEqual({ type: 'text-delta', textDelta: 'Hel' });
    expect(chunks.at(-1)).toEqual(expect.objectContaining({ code: 'ABORTED' }));
  });

  it('uses the given fetch instead of the global one, and passes credentials', async () => {
    const globalFetch = vi.fn();
    vi.stubGlobal('fetch', globalFetch);
    const customFetch = vi
      .fn()
      .mockResolvedValue(createSSEResponse(['{"type":"finish","finishReason":"stop"}']));

    await collect({
      api: 'https://api.example.com/chat',
      messages: userMessage,
      fetch: customFetch,
      credentials: 'include',
    });

    expect(globalFetch).not.toHaveBeenCalled();
    expect(customFetch).toHaveBeenCalledTimes(1);
    expect(customFetch.mock.calls[0][1].credentials).toBe('include');
  });
});

describe('streamChat — stream endings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('adds a finish when the backend omits it, but not after an error chunk', async () => {
    const run = async (lines: string[]) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(createSSEResponse(lines)));
      const chunks: StreamChunk[] = [];
      for await (const c of streamChat({ api: 'https://x', messages: [] })) chunks.push(c);
      return chunks.map((c) => c.type);
    };
    expect(await run(['{"type":"text-delta","textDelta":"a"}'])).toEqual(['text-delta', 'finish']);
    expect(
      await run(['{"type":"text-delta","textDelta":"a"}', '{"type":"error","error":"boom"}']),
    ).toEqual(['text-delta', 'error']);
  });
});
