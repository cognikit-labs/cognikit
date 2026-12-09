import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolCall } from '../../types.js';
import { type VoiceOptions, createVoiceSession } from '../../voice/session.js';
import type {
  VoiceConnectRequest,
  VoiceConnection,
  VoiceTransport,
} from '../../voice/transport.js';
import type { VoiceClientEvent, VoiceServerEvent } from '../../voice/types.js';

interface FakeConnection extends VoiceConnection {
  request: VoiceConnectRequest;
  sent: VoiceClientEvent[];
  mic: boolean[];
  closed: boolean;
  emit(...events: VoiceServerEvent[]): void;
  drop(reason?: string): void;
}

/** A transport whose connections the test drives. `failures` makes the next connects reject. */
function fakeTransport() {
  const connections: FakeConnection[] = [];
  const state = { failures: [] as Error[] };
  const transport: VoiceTransport = {
    async connect(request) {
      const failure = state.failures.shift();
      if (failure) throw failure;
      const connection: FakeConnection = {
        request,
        sent: [],
        mic: [],
        closed: false,
        send(event) {
          this.sent.push(event);
        },
        setMicEnabled(enabled) {
          this.mic.push(enabled);
        },
        close() {
          this.closed = true;
        },
        emit(...events) {
          for (const event of events) request.onEvent(event);
        },
        drop(reason = 'gone') {
          request.onClose({ reason });
        },
      };
      connections.push(connection);
      return connection;
    },
  };
  return { transport, connections, state };
}

function fakeMicrophone() {
  const tracks = [
    {
      stopped: false,
      stop() {
        this.stopped = true;
      },
    },
  ];
  return {
    stream: { getTracks: () => tracks, getAudioTracks: () => tracks } as unknown as MediaStream,
    tracks,
  };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

let fake: ReturnType<typeof fakeTransport>;

function setup(options: Partial<VoiceOptions> = {}) {
  fake = fakeTransport();
  const mic = fakeMicrophone();
  const url = vi.fn(async () => `wss://agent.test/call?token=${url.mock.calls.length}`);
  const opts: VoiceOptions = {
    url,
    transport: fake.transport,
    microphone: async () => mic.stream,
    audio: false,
    ...options,
  };
  const session = createVoiceSession(() => opts);
  const last = () => fake.connections.at(-1) as FakeConnection;
  return { session, url, mic, last, opts };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('connecting', () => {
  it('gets the URL, sends start, and is connected once the agent is ready', async () => {
    const onReady = vi.fn();
    const { session, url, last } = setup({ onReady, metadata: { study: 's1' } });
    expect(session.getSnapshot().status).toBe('idle');

    await session.connect();
    expect(url).toHaveBeenCalledTimes(1);
    expect(last().request.url).toBe('wss://agent.test/call?token=1');
    expect(last().sent).toEqual([
      { type: 'start', inputSampleRate: 16000, metadata: { study: 's1' } },
    ]);
    expect(session.getSnapshot().status).toBe('connecting');
    expect(session.sendMessage({ x: 1 })).toBe(false);

    last().emit({ type: 'ready' });
    expect(session.getSnapshot()).toMatchObject({ status: 'connected', agentState: 'listening' });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(session.sendMessage({ x: 1 })).toBe(true);
    expect(last().sent.at(-1)).toEqual({ type: 'message', data: { x: 1 } });
  });

  it('passes the microphone to the transport and fails with MIC_DENIED without one', async () => {
    const { session, last, mic } = setup();
    await session.connect();
    expect(last().request.microphone).toBe(mic.stream);

    const onError = vi.fn();
    const denied = setup({
      onError,
      microphone: () => Promise.reject(new Error('Permission denied')),
    });
    await denied.session.connect();
    expect(fake.connections).toHaveLength(0);
    expect(denied.session.getSnapshot()).toMatchObject({ status: 'error' });
    expect(denied.session.getSnapshot().error).toContain('Permission denied');
    expect(onError.mock.calls[0]?.[0]).toMatchObject({ code: 'MIC_DENIED' });
  });

  it('works with no microphone', async () => {
    const { session, last } = setup({ microphone: false });
    await session.connect();
    expect(last().request.microphone).toBeNull();
  });

  it('ignores connect() while a call is running', async () => {
    const { session } = setup();
    await session.connect();
    await session.connect();
    expect(fake.connections).toHaveLength(1);
  });
});

describe('transcript', () => {
  it('merges interim user speech, joins agent sentences, and closes turns', async () => {
    const { session, last } = setup();
    await session.connect();
    last().emit(
      { type: 'ready' },
      { type: 'agent-started-speaking' },
      { type: 'agent-transcript', text: 'Hello.' },
      { type: 'agent-transcript', text: 'How are you?' },
    );
    expect(session.getSnapshot().agentState).toBe('speaking');
    last().emit({ type: 'agent-stopped-speaking' });
    last().emit(
      { type: 'user-transcript', text: 'I am', final: false },
      { type: 'user-transcript', text: 'I am fine', final: true },
    );
    const { transcript, agentState } = session.getSnapshot();
    expect(agentState).toBe('thinking');
    expect(transcript.map(({ role, text, final }) => ({ role, text, final }))).toEqual([
      { role: 'agent', text: 'Hello. How are you?', final: true },
      { role: 'user', text: 'I am fine', final: true },
    ]);
  });

  it('adds typed text as a user turn and sends it', async () => {
    const { session, last } = setup();
    await session.connect();
    expect(session.sendText('hi')).toBe(false);
    last().emit({ type: 'ready' });
    expect(session.sendText('hi')).toBe(true);
    expect(last().sent.at(-1)).toEqual({ type: 'text', text: 'hi' });
    expect(session.getSnapshot().transcript.at(-1)).toMatchObject({ role: 'user', text: 'hi' });
  });
});

describe('tool calls', () => {
  const call = (id: string, args = '{}') => ({
    type: 'tool-call' as const,
    toolCall: {
      id,
      type: 'function' as const,
      function: { name: 'submit_answer', arguments: args },
    },
  });

  it('answers with the handler result, once per call id', async () => {
    const onToolCall = vi.fn(async (_args: { toolCall: ToolCall }) => ({ saved: true }));
    const { session, last } = setup({ onToolCall });
    await session.connect();
    last().emit({ type: 'ready' }, call('t1', '{"value":4}'), call('t1'));
    await flush();
    expect(onToolCall).toHaveBeenCalledTimes(1);
    expect(onToolCall.mock.calls[0]?.[0]).toMatchObject({
      toolCall: { function: { arguments: '{"value":4}' } },
    });
    expect(last().sent.filter((e) => e.type === 'tool-result')).toEqual([
      { type: 'tool-result', toolCallId: 't1', result: { saved: true } },
    ]);
  });

  it('sends a thrown error as the tool error', async () => {
    const { session, last } = setup({
      onToolCall: () => {
        throw new Error('an answer is required');
      },
    });
    await session.connect();
    last().emit({ type: 'ready' }, call('t1'));
    await flush();
    expect(last().sent.at(-1)).toEqual({
      type: 'tool-result',
      toolCallId: 't1',
      error: { name: 'Error', message: 'an answer is required' },
    });
  });

  it('keeps a call pending for addToolResult when the handler returns undefined', async () => {
    const { session, last } = setup({ onToolCall: () => undefined });
    await session.connect();
    last().emit({ type: 'ready' }, call('t1'));
    await flush();
    expect(session.getSnapshot().pendingToolCalls.map((c) => c.id)).toEqual(['t1']);
    expect(session.addToolResult('t1', 'ok')).toBe(true);
    expect(session.addToolResult('t1', 'again')).toBe(false);
    expect(last().sent.at(-1)).toEqual({ type: 'tool-result', toolCallId: 't1', result: 'ok' });
    expect(session.getSnapshot().pendingToolCalls).toEqual([]);
  });

  it("doesn't send a result to a newer connection", async () => {
    let resolve: (v: unknown) => void = () => {};
    const { session, last } = setup({
      onToolCall: () =>
        new Promise((r) => {
          resolve = r;
        }),
    });
    await session.connect();
    const first = last();
    first.emit({ type: 'ready' }, call('t1'));
    first.drop();
    await vi.advanceTimersByTimeAsync(1000);
    resolve('late');
    await flush();
    expect(first.sent.some((e) => e.type === 'tool-result')).toBe(false);
    expect(last().sent.some((e) => e.type === 'tool-result')).toBe(false);
  });
});

describe('microphone', () => {
  it('push-to-talk starts muted, unmutes on request, and mutes when the agent speaks', async () => {
    const { session, last } = setup({ micMode: 'push-to-talk' });
    expect(session.getSnapshot().micEnabled).toBe(false);
    await session.connect();
    expect(last().mic).toEqual([false]);
    last().emit({ type: 'ready' });

    session.setMicEnabled(true);
    expect(last().mic.at(-1)).toBe(true);
    expect(last().sent.at(-1)).toEqual({ type: 'mute', muted: false });
    expect(session.getSnapshot().micEnabled).toBe(true);

    last().emit({ type: 'agent-started-speaking' });
    expect(last().mic.at(-1)).toBe(false);
    expect(session.getSnapshot().micEnabled).toBe(false);
  });

  it('open mic stays on while the agent speaks', async () => {
    const { session, last } = setup();
    await session.connect();
    last().emit({ type: 'ready' }, { type: 'agent-started-speaking' });
    expect(last().mic).toEqual([true]);
    expect(session.getSnapshot().micEnabled).toBe(true);
  });
});

describe('ending', () => {
  it('ends when the agent sends end, without reconnecting', async () => {
    const onEnd = vi.fn();
    const { session, last, mic, url } = setup({ onEnd });
    await session.connect();
    last().emit({ type: 'ready' }, { type: 'end', reason: 'completed' });
    expect(session.getSnapshot()).toMatchObject({
      status: 'ended',
      end: { by: 'agent', reason: 'completed' },
    });
    expect(onEnd).toHaveBeenCalledWith({ by: 'agent', reason: 'completed' });
    expect(last().closed).toBe(true);
    expect(mic.tracks[0]?.stopped).toBe(true);
    last().drop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(url).toHaveBeenCalledTimes(1);
  });

  it('disconnect() ends the call and ignores later events', async () => {
    const onEnd = vi.fn();
    const { session, last } = setup({ onEnd });
    await session.connect();
    const connection = last();
    connection.emit({ type: 'ready' });
    session.disconnect();
    expect(connection.closed).toBe(true);
    expect(session.getSnapshot()).toMatchObject({ status: 'ended', end: { by: 'user' } });
    expect(onEnd).toHaveBeenCalledWith({ by: 'user' });
    connection.emit({ type: 'agent-transcript', text: 'late' });
    expect(session.getSnapshot().transcript).toEqual([]);
  });

  it('can start a new call after one ended, keeping the transcript', async () => {
    const { session, last } = setup();
    await session.connect();
    last().emit({ type: 'ready' }, { type: 'agent-transcript', text: 'Hi.' }, { type: 'end' });
    await session.connect();
    expect(fake.connections).toHaveLength(2);
    last().emit({ type: 'ready' });
    expect(session.getSnapshot()).toMatchObject({ status: 'connected', end: null });
    expect(session.getSnapshot().transcript).toHaveLength(1);
  });

  it('reports an agent error without ending the call', async () => {
    const onError = vi.fn();
    const { session, last } = setup({ onError });
    await session.connect();
    last().emit({ type: 'ready' }, { type: 'error', error: 'TTS hiccup', code: 'TTS' });
    expect(onError.mock.calls[0]?.[0]).toMatchObject({ message: 'TTS hiccup', code: 'TTS' });
    expect(session.getSnapshot().status).toBe('connected');
  });
});

describe('reconnecting', () => {
  it('reconnects after a drop with a fresh URL and runs onReady again', async () => {
    const onReady = vi.fn();
    const { session, last, url } = setup({ onReady });
    await session.connect();
    last().emit({ type: 'ready' }, { type: 'agent-transcript', text: 'Question one.' });
    last().drop('network');
    expect(session.getSnapshot().status).toBe('reconnecting');

    await vi.advanceTimersByTimeAsync(999);
    expect(url).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(url).toHaveBeenCalledTimes(2);
    expect(last().request.url).toBe('wss://agent.test/call?token=2');
    expect(last().sent[0]).toMatchObject({ type: 'start' });
    last().emit({ type: 'ready' });
    expect(session.getSnapshot().status).toBe('connected');
    expect(onReady).toHaveBeenCalledTimes(2);
    expect(session.getSnapshot().transcript.map((t) => t.text)).toEqual(['Question one.']);
  });

  it('tries 3 times (1 s, 3 s, 10 s), then ends the call', async () => {
    const onEnd = vi.fn();
    const { session, last, url } = setup({ onEnd });
    await session.connect();
    last().emit({ type: 'ready' });
    fake.state.failures.push(new Error('refused'), new Error('refused'), new Error('refused'));
    last().drop();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(url).toHaveBeenCalledTimes(3);
    expect(session.getSnapshot().status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(url).toHaveBeenCalledTimes(4);
    expect(session.getSnapshot()).toMatchObject({
      status: 'ended',
      end: { by: 'connection', reason: 'refused' },
    });
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('resets the count once a try reaches ready', async () => {
    const { session, last } = setup({ reconnect: { attempts: 1, delays: [10] } });
    await session.connect();
    for (let i = 0; i < 3; i++) {
      last().emit({ type: 'ready' });
      last().drop();
      await vi.advanceTimersByTimeAsync(10);
    }
    expect(fake.connections).toHaveLength(4);
    expect(session.getSnapshot().status).toBe('reconnecting');
  });

  it('fails with CONNECTION_FAILED when no try ever connects', async () => {
    const onError = vi.fn();
    const { session } = setup({ onError, reconnect: { attempts: 1, delays: [5] } });
    fake.state.failures.push(new Error('nope'), new Error('still nope'));
    await session.connect();
    expect(session.getSnapshot().status).toBe('connecting');
    await vi.advanceTimersByTimeAsync(5);
    expect(session.getSnapshot().status).toBe('error');
    expect(onError.mock.calls[0]?.[0]).toMatchObject({ code: 'CONNECTION_FAILED' });
  });

  it('counts a try that never gets ready as failed', async () => {
    const { session, last } = setup({ readyTimeout: 500 });
    await session.connect();
    const first = last();
    await vi.advanceTimersByTimeAsync(500);
    expect(first.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fake.connections).toHaveLength(2);
  });

  it('stops at once on a non-retryable error from url()', async () => {
    const { session } = setup({
      url: () => {
        throw Object.assign(new Error('study is not voice-enabled'), { retryable: false });
      },
    });
    await session.connect();
    expect(session.getSnapshot()).toMatchObject({ status: 'error' });
    expect(session.getSnapshot().error).toContain('study is not voice-enabled');
  });

  it("doesn't reconnect with reconnect: false", async () => {
    const { session, last } = setup({ reconnect: false });
    await session.connect();
    last().emit({ type: 'ready' });
    last().drop('network');
    expect(session.getSnapshot()).toMatchObject({
      status: 'ended',
      end: { by: 'connection', reason: 'network' },
    });
  });

  it('disconnect() during a reconnect wait cancels it', async () => {
    const { session, last, url } = setup();
    await session.connect();
    last().emit({ type: 'ready' });
    last().drop();
    session.disconnect();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(url).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().status).toBe('ended');
  });
});
