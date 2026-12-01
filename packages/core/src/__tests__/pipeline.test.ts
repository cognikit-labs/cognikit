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

  it('flushes a trailing reasoning block with no signature (OpenAI-style)', async () => {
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
    expect(body.max_tokens).toBe(100);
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
    // Regression test: previously ToolResult.error (an Error instance)
    // was silently dropped, since JSON.stringify(new Error(...)) === '{}'.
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
    expect(body.messages[0].tool_results[0].is_error).toBe(true);
    expect(body.messages[0].tool_results[0].error.message).toBe('API timeout');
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
    expect(body.top_p).toBe(0.9);
    expect(body.stop).toEqual(['\n\n']);
    expect(body.presence_penalty).toBe(0.5);
    expect(body.frequency_penalty).toBe(0.2);
    expect(body.seed).toBe(42);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.tool_choice).toBe('required');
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
    const fetchMock = vi.fn().mockResolvedValue(
      createJSONResponse({
        object: 'chat.completion',
        choices: [
          { index: 0, message: { role: 'assistant', content: 'Hi there' }, finish_reason: 'stop' },
        ],
      }),
    );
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

  it('decodes a complete OpenAI-style JSON response into the same ChatResponse shape', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createJSONResponse({
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'The answer is 42.' },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
    );

    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'What is the answer?' }],
      stream: false,
    });

    const response = await done;
    expect(response.message.content).toBe('The answer is 42.');
    expect(response.finishReason).toBe('stop');
    expect(response.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
  });

  it('decodes a complete Anthropic-style JSON response with a tool call', async () => {
    vi.mocked(fetch).mockResolvedValue(
      createJSONResponse({
        type: 'message',
        role: 'assistant',
        content: [
          { type: 'text', text: 'Let me check.' },
          { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'NYC' } },
        ],
        stop_reason: 'tool_use',
        usage: { input_tokens: 20, output_tokens: 10 },
      }),
    );

    const onChunk = vi.fn();
    const { done } = runChat({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user', content: 'Weather in NYC?' }],
      stream: false,
      onChunk,
    });

    const response = await done;
    expect(response.message.content).toBe('Let me check.');
    expect(response.finishReason).toBe('tool-calls');
    expect(onChunk).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'tool-call',
        toolCall: expect.objectContaining({
          id: 'toolu_1',
          function: expect.objectContaining({ name: 'get_weather' }),
        }),
      }),
    );
  });

  it('still retries a non-streaming request on a 5xx error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createErrorResponse(500))
      .mockResolvedValueOnce(
        createJSONResponse({
          object: 'chat.completion',
          choices: [
            { index: 0, message: { role: 'assistant', content: 'Hi' }, finish_reason: 'stop' },
          ],
        }),
      );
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

// ---------------------------------------------------------------------------
// Regressions found by running the built package against realistic streams
// ---------------------------------------------------------------------------

/** A Response streaming raw SSE text (supports `event:` lines, unlike createSSEResponse). */
function rawSSEResponse(sse: string): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sse));
        controller.close();
      },
    }),
  );
}

const userMessage = [{ id: '1', role: 'user' as const, content: 'Hi' }];

describe('runChat — real-world regressions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('assembles OpenAI streamed tool calls and keeps finishReason tool-calls despite [DONE]', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          createSSEResponse([
            '{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"get_weather","arguments":""}}]}}]}',
            '{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"city\\":"}}]}}]}',
            '{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"Paris\\"}"}}]}}]}',
            '{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}',
            '[DONE]',
          ]),
        ),
    );

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.finishReason).toBe('tool-calls');
    expect(response.message.toolCalls).toEqual([
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'get_weather', arguments: '{"city":"Paris"}' },
      },
    ]);
  });

  it('assembles parallel OpenAI tool calls and gives argument-less calls "{}"', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          createSSEResponse([
            '{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"now","arguments":""}},{"index":1,"id":"call_b","function":{"name":"search","arguments":""}}]}}]}',
            '{"choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"function":{"arguments":"{\\"q\\":\\"x\\"}"}}]}}]}',
            '{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}',
            '[DONE]',
          ]),
        ),
    );

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.message.toolCalls?.map((tc) => [tc.id, tc.function.arguments])).toEqual([
      ['call_a', '{}'],
      ['call_b', '{"q":"x"}'],
    ]);
  });

  it('picks up OpenAI include_usage usage sent after the finish chunk', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          createSSEResponse([
            '{"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}],"usage":null}',
            '{"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":2,"total_tokens":12}}',
            '[DONE]',
          ]),
        ),
    );

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.usage).toEqual({ promptTokens: 10, completionTokens: 2, totalTokens: 12 });
  });

  it('produces valid Anthropic tool-call JSON and keeps input tokens from message_start', async () => {
    const sse = [
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","usage":{"input_tokens":50,"output_tokens":1}}}',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"get_weather","input":{}}}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":"}}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\\"Paris\\"}"}}',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":20}}',
      'event: message_stop\ndata: {"type":"message_stop"}',
    ]
      .map((e) => `${e}\n\n`)
      .join('');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(rawSSEResponse(sse)));

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.finishReason).toBe('tool-calls');
    const args = response.message.toolCalls?.[0].function.arguments ?? '';
    expect(JSON.parse(args)).toEqual({ city: 'Paris' });
    expect(response.usage).toEqual({ promptTokens: 50, completionTokens: 20, totalTokens: 70 });
  });

  it('keeps Gemini text that arrives in the same event as finishReason', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          createSSEResponse([
            '{"candidates":[{"content":{"parts":[{"text":"Hello "}]},"index":0}]}',
            '{"candidates":[{"content":{"parts":[{"text":"world"}]},"finishReason":"STOP","index":0}]}',
          ]),
        ),
    );

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.message.content).toBe('Hello world');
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
              encoder.encode('data: {"choices":[{"index":0,"delta":{"content":"Hello "}}]}\n\n'),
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
          '{"choices":[{"index":0,"delta":{"content":"Hello world"},"finish_reason":"stop"}]}',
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
            '{"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}',
          ]),
        ),
    );

    const response = await runChat({ api: 'https://api.example.com/chat', messages: userMessage })
      .done;

    expect(response.message.content).toBe('ok');
    expect(response.id).toMatch(/^[0-9a-f]{32}$/);
  });
});
