/**
 * End-to-end: the logic behind `useChat` (core's chat store) against the
 * reference backend over real HTTP. React rendering itself is covered by the
 * playground; these check the behavior users see through the hook.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

const at = (scenario: string) => `${server.url}?scenario=${scenario}`;

describe('useChat behavior over HTTP', () => {
  it('streams replies across turns', async () => {
    const chat = createChatStore(() => ({ api: at('echo') }));
    await chat.send('first');
    await chat.send('second');

    const { messages, status } = chat.getSnapshot();
    expect(status).toBe('done');
    expect(messages.map((m) => m.content)).toEqual([
      'first',
      'You said: first — héllo 👋',
      'second',
      'You said: second — héllo 👋',
    ]);
  });

  it('runs a browser-side tool and continues automatically', async () => {
    const onToolCall = vi.fn(({ toolCall }) => ({
      city: JSON.parse(toolCall.function.arguments).city,
      tempC: 7,
    }));
    const chat = createChatStore(() => ({ api: at('tools'), onToolCall }));
    await chat.send('What is the weather in Oslo?');

    expect(onToolCall).toHaveBeenCalledTimes(1);
    const { messages } = chat.getSnapshot();
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(messages.at(-1)?.content).toBe('The tool returned {"city":"Oslo","tempC":7}.');
  });

  it('waits for approval when onToolCall leaves a call unanswered', async () => {
    const chat = createChatStore(() => ({ api: at('tools'), onToolCall: () => undefined }));
    await chat.send('What is the weather in Rome?');
    const [call] = chat.getSnapshot().pendingToolCalls;
    expect(call.function.name).toBe('get_weather');

    await chat.addToolResult(call.id, { tempC: 25 });
    expect(chat.getSnapshot().messages.at(-1)?.content).toBe('The tool returned {"tempC":25}.');
  });

  it('stop keeps the partial reply and the backend sees the disconnect', async () => {
    const before = server.stats.disconnects;
    const chat = createChatStore(() => ({ api: at('slow') }));
    const sending = chat.send('count');
    await vi.waitFor(() => expect(chat.getSnapshot().status).toBe('streaming'));
    chat.stop();
    await sending;

    expect(chat.getSnapshot().status).toBe('aborted');
    expect(chat.getSnapshot().messages.at(-1)?.content).toMatch(/^1 /);
    await vi.waitFor(() => expect(server.stats.disconnects).toBe(before + 1));
  });

  it('reports a backend error, then retry succeeds with the latest options', async () => {
    let scenario = 'error';
    const onError = vi.fn();
    const chat = createChatStore(() => ({ api: at(scenario), onError }));
    await chat.send('hello');
    expect(chat.getSnapshot()).toEqual(
      expect.objectContaining({ status: 'error', error: 'The model backend failed' }),
    );
    expect(onError).toHaveBeenCalledTimes(1);

    scenario = 'echo';
    await chat.retry();
    expect(chat.getSnapshot().messages.at(-1)?.content).toBe('You said: hello — héllo 👋');
  });

  it('times out a silent backend', async () => {
    const chat = createChatStore(() => ({ api: at('stall'), timeout: 100 }));
    await chat.send('anyone?');
    expect(chat.getSnapshot().status).toBe('error');
    expect(chat.getSnapshot().error).toMatch(/Timed out/);
  });
});
