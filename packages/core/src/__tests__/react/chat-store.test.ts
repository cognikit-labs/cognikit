import { describe, expect, it, vi } from 'vitest';
import { type UseChatOptions, createChatStore } from '../../react/chat-store.js';
import type { Message } from '../../types.js';

const encoder = new TextEncoder();
const sse = (...chunks: object[]) =>
  new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''));
const text = (t: string) => ({ type: 'text-delta', textDelta: t });
const finish = (finishReason = 'stop') => ({ type: 'finish', finishReason });
const toolCall = (id: string, args = '{}') => ({
  type: 'tool-call',
  toolCall: { id, type: 'function', function: { name: 'get_weather', arguments: args } },
});

/** A response that sends one chunk and then stays open until aborted. */
function stalling(signal: AbortSignal | null | undefined): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(text('Part'))}\n\n`));
        signal?.addEventListener('abort', () => controller.error(signal.reason));
      },
    }),
  );
}

/** A `fetch` mock that answers each call with the next response factory. */
function fetchSequence(...responses: Array<(init?: RequestInit) => Response>) {
  let i = 0;
  return vi.fn<typeof fetch>(async (_input, init) =>
    responses[Math.min(i++, responses.length - 1)](init),
  );
}

const bodyOf = (fetchMock: ReturnType<typeof fetchSequence>, call: number) =>
  JSON.parse(fetchMock.mock.calls[call][1]?.body as string) as { messages: Message[] };

function store(options: Partial<UseChatOptions> & { fetch: UseChatOptions['fetch'] }) {
  return createChatStore(() => ({ api: '/api/chat', retry: false, ...options }));
}

describe('createChatStore — sending', () => {
  it('streams a reply and commits it under the same id it streamed with', async () => {
    const fetchMock = fetchSequence(() => sse(text('Hel'), text('lo'), finish()));
    const chat = store({ fetch: fetchMock });
    const seen: string[] = [];
    const draftIds = new Set<string>();
    chat.subscribe(() => {
      const s = chat.getSnapshot();
      seen.push(s.status);
      const last = s.messages.at(-1);
      if (last?.role === 'assistant') draftIds.add(last.id);
    });

    await chat.send('Hi');

    const s = chat.getSnapshot();
    expect(s.status).toBe('done');
    expect(s.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Hi'],
      ['assistant', 'Hello'],
    ]);
    expect(seen).toContain('streaming');
    expect(draftIds.size).toBe(1); // no key change when the draft is committed
  });

  it('returns the same snapshot object until something changes', async () => {
    const chat = store({ fetch: fetchSequence(() => sse(text('a'), finish())) });
    expect(chat.getSnapshot()).toBe(chat.getSnapshot());
    const before = chat.getSnapshot();
    await chat.send('x');
    expect(chat.getSnapshot()).not.toBe(before);
    expect(chat.getSnapshot()).toBe(chat.getSnapshot());
  });

  it('ignores send while a request is running', async () => {
    const fetchMock = fetchSequence((init) => stalling(init?.signal));
    const chat = store({ fetch: fetchMock });
    const first = chat.send('one');
    await vi.waitFor(() => expect(chat.getSnapshot().status).toBe('streaming'));
    await chat.send('two');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    chat.stop();
    await first;
  });

  it('starts from initialMessages and sends the whole conversation', async () => {
    const fetchMock = fetchSequence(() => sse(text('ok'), finish()));
    const history: Message[] = [
      { id: 'a', role: 'user', content: 'earlier' },
      { id: 'b', role: 'assistant', content: 'reply' },
    ];
    const chat = store({ fetch: fetchMock, initialMessages: history });
    expect(chat.getSnapshot().messages).toEqual(history);

    await chat.send('now');
    expect(bodyOf(fetchMock, 0).messages.map((m) => m.content)).toEqual([
      'earlier',
      'reply',
      'now',
    ]);
  });

  it('reports token usage and calls onFinish with the reply', async () => {
    const onFinish = vi.fn();
    const chat = store({
      fetch: fetchSequence(() =>
        sse(text('hi'), { ...finish(), usage: { promptTokens: 2, completionTokens: 3 } }),
      ),
      onFinish,
    });
    await chat.send('x');
    expect(chat.getSnapshot().usage).toEqual({
      promptTokens: 2,
      completionTokens: 3,
      totalTokens: 5,
    });
    expect(onFinish).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'assistant', content: 'hi' }),
    );
  });
});

describe('createChatStore — stop, errors, retry', () => {
  it('stop aborts and keeps the partial reply visible', async () => {
    const chat = store({ fetch: fetchSequence((init) => stalling(init?.signal)) });
    const sending = chat.send('x');
    await vi.waitFor(() => expect(chat.getSnapshot().status).toBe('streaming'));
    chat.stop();
    await sending;

    const s = chat.getSnapshot();
    expect(s.status).toBe('aborted');
    expect(s.messages.at(-1)).toEqual(
      expect.objectContaining({ role: 'assistant', content: 'Part' }),
    );
  });

  it('an error chunk sets error and calls onError with the code', async () => {
    const onError = vi.fn();
    const chat = store({
      fetch: fetchSequence(() => sse(text('Par'), { type: 'error', error: 'boom', code: 'X' })),
      onError,
    });
    await chat.send('x');

    const s = chat.getSnapshot();
    expect(s.status).toBe('error');
    expect(s.error).toBe('boom');
    expect(s.messages.at(-1)?.content).toBe('Par');
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom', code: 'X' }));
  });

  it('retry re-sends the failed request', async () => {
    const fetchMock = fetchSequence(
      () => sse({ type: 'error', error: 'boom' }),
      () => sse(text('fine'), finish()),
    );
    const chat = store({ fetch: fetchMock });
    await chat.send('x');
    await chat.retry();

    expect(bodyOf(fetchMock, 1)).toEqual(bodyOf(fetchMock, 0));
    expect(chat.getSnapshot().messages.map((m) => m.content)).toEqual(['x', 'fine']);
  });

  it('retry after a finished reply regenerates it', async () => {
    const fetchMock = fetchSequence(
      () => sse(text('first'), finish()),
      () => sse(text('second'), finish()),
    );
    const chat = store({ fetch: fetchMock });
    await chat.send('x');
    await chat.retry();

    expect(bodyOf(fetchMock, 1).messages.map((m) => m.content)).toEqual(['x']);
    expect(chat.getSnapshot().messages.map((m) => m.content)).toEqual(['x', 'second']);
  });
});

describe('createChatStore — tool calls', () => {
  it('runs tools with onToolCall and continues automatically', async () => {
    const fetchMock = fetchSequence(
      () => sse(toolCall('c1', '{"city":"Paris"}'), finish('tool-calls')),
      () => sse(text('It is 18°C.'), finish()),
    );
    const onToolCall = vi.fn(({ toolCall: call }) => ({
      tempC: 18,
      city: JSON.parse(call.function.arguments).city,
    }));
    const chat = store({ fetch: fetchMock, onToolCall });
    await chat.send('weather?');

    expect(onToolCall).toHaveBeenCalledTimes(1);
    expect(bodyOf(fetchMock, 1).messages.at(-1)).toEqual(
      expect.objectContaining({
        role: 'tool',
        toolResults: [
          { toolCallId: 'c1', toolName: 'get_weather', result: { tempC: 18, city: 'Paris' } },
        ],
      }),
    );
    const s = chat.getSnapshot();
    expect(s.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(s.pendingToolCalls).toEqual([]);
  });

  it('leaves calls without a result pending until addToolResult', async () => {
    const fetchMock = fetchSequence(
      () => sse(toolCall('c1'), toolCall('c2'), finish('tool-calls')),
      () => sse(text('done'), finish()),
    );
    // Answers c1 automatically; c2 needs the user.
    const chat = store({
      fetch: fetchMock,
      onToolCall: ({ toolCall: call }) => (call.id === 'c1' ? 'auto' : undefined),
    });
    await chat.send('go');
    expect(chat.getSnapshot().pendingToolCalls.map((c) => c.id)).toEqual(['c2']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await chat.addToolResult('c2', 'approved');
    expect(
      bodyOf(fetchMock, 1)
        .messages.at(-1)
        ?.toolResults?.map((r) => r.result),
    ).toEqual(['auto', 'approved']);
    expect(chat.getSnapshot().messages.at(-1)?.content).toBe('done');
  });

  it('sends a thrown tool error back as the tool result error', async () => {
    const fetchMock = fetchSequence(
      () => sse(toolCall('c1'), finish('tool-calls')),
      () => sse(text('sorry'), finish()),
    );
    const chat = store({
      fetch: fetchMock,
      onToolCall: () => {
        throw new Error('no network');
      },
    });
    await chat.send('go');
    expect(bodyOf(fetchMock, 1).messages.at(-1)?.toolResults?.[0]).toEqual(
      expect.objectContaining({ result: null, error: { name: 'Error', message: 'no network' } }),
    );
  });

  it('stops continuing automatically after maxSteps', async () => {
    const fetchMock = fetchSequence(() => sse(toolCall('loop'), finish('tool-calls')));
    const chat = store({ fetch: fetchMock, onToolCall: () => 'again', maxSteps: 2 });
    await chat.send('go');

    expect(fetchMock).toHaveBeenCalledTimes(3); // the send plus 2 automatic steps
    expect(chat.getSnapshot().pendingToolCalls.map((c) => c.id)).toEqual(['loop']);
  });
});

describe('createChatStore — history', () => {
  it('setMessages replaces the conversation and reset clears it', async () => {
    const chat = store({ fetch: fetchSequence(() => sse(text('a'), finish())) });
    await chat.send('x');
    chat.setMessages([{ id: 'n', role: 'user', content: 'edited' }]);
    expect(chat.getSnapshot()).toEqual(
      expect.objectContaining({
        status: 'idle',
        messages: [{ id: 'n', role: 'user', content: 'edited' }],
      }),
    );
    chat.reset();
    expect(chat.getSnapshot().messages).toEqual([]);
  });

  it('reset during a request stops it and nothing from it lands afterwards', async () => {
    const onFinish = vi.fn();
    const chat = store({ fetch: fetchSequence((init) => stalling(init?.signal)), onFinish });
    const sending = chat.send('x');
    await vi.waitFor(() => expect(chat.getSnapshot().status).toBe('streaming'));
    chat.reset();
    await sending;

    expect(chat.getSnapshot()).toEqual(expect.objectContaining({ status: 'idle', messages: [] }));
    expect(onFinish).not.toHaveBeenCalled();
  });
});
