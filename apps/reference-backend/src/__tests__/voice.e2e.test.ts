/**
 * End-to-end voice: @cognikit/core's voice session and WebSocket voice
 * transport against the reference backend's scripted voice agent, over a real
 * socket (localhost, Node 22+ global WebSocket). Audio devices are replaced by
 * an in-memory `VoiceAudio`.
 */

import type { ToolCall } from '@cognikit/core';
import {
  type VoiceAudio,
  type VoiceOptions,
  type VoiceSession,
  createVoiceSession,
} from '@cognikit/core/voice';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type RunningServer, startServer } from '../server.js';

let server: RunningServer;

beforeAll(async () => {
  server = await startServer({ voicePaceMs: 1 });
});

afterAll(async () => {
  await server.close();
});

async function waitFor(check: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** In-memory audio: records what the agent played; `speak` feeds microphone frames. */
function memoryAudio() {
  let onFrame: ((pcm: ArrayBuffer) => void) | undefined;
  const audio = {
    playedBytes: 0,
    rates: new Set<number>(),
    flushes: 0,
    async capture(_stream: MediaStream, _rate: number, cb: (pcm: ArrayBuffer) => void) {
      onFrame = cb;
      return () => {
        onFrame = undefined;
      };
    },
    play(pcm: ArrayBuffer, rate: number) {
      audio.playedBytes += pcm.byteLength;
      audio.rates.add(rate);
    },
    flush() {
      audio.flushes++;
    },
    close() {},
    /** `ms` of 16 kHz PCM16 audio, loud (a tone) or silent, in 20 ms frames. */
    speak(ms: number, loud: boolean) {
      for (let f = 0; f < ms / 20; f++) {
        const view = new DataView(new ArrayBuffer(640));
        for (let i = 0; i < 320; i++) {
          view.setInt16(i * 2, loud ? Math.round(Math.sin(i / 5) * 8000) : 0, true);
        }
        onFrame?.(view.buffer);
      }
    },
  };
  return audio;
}

const sessions: VoiceSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.disconnect();
});

function call(options: Partial<VoiceOptions> & { scenario?: string } = {}) {
  const audio = memoryAudio();
  const { scenario = 'agent', ...rest } = options;
  const url = vi.fn(() => `${server.voiceUrl}?scenario=${scenario}`);
  const session = createVoiceSession(() => ({
    url,
    microphone: false,
    audio: audio as VoiceAudio,
    ...rest,
  }));
  sessions.push(session);
  const snap = () => session.getSnapshot();
  const said = () => snap().transcript.map((t) => `${t.role}: ${t.text}`);
  return { session, audio, url, snap, said };
}

describe.skipIf(typeof WebSocket === 'undefined')('voice over WebSocket', () => {
  it('connects, sends start, and hears the agent', async () => {
    const onReady = vi.fn(({ sendMessage }) => sendMessage({ say: 'Question one.' }));
    const { session, audio, snap, said } = call({ onReady, metadata: { study: 's1' } });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    expect(server.stats.voice.lastStart).toEqual({
      type: 'start',
      inputSampleRate: 16000,
      metadata: { study: 's1' },
    });
    await waitFor(
      () => snap().agentState === 'listening' && said().length === 1 && audio.playedBytes > 0,
    );
    expect(said()).toEqual(['agent: Question one.']);
    expect([...audio.rates]).toEqual([24000]);
  });

  it('typed text gets an answer', async () => {
    const { session, snap, said } = call();
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    session.sendText('hello');
    await waitFor(() => said().length === 2 && snap().transcript[1]?.final === true);
    expect(said()).toEqual(['user: hello', 'agent: You said: hello.']);
  });

  it('runs the page tool and replies with its result', async () => {
    const onToolCall = vi.fn(async (_args: { toolCall: ToolCall }) => ({
      saved: true,
      say: 'Question two.',
    }));
    const { session, snap, said } = call({ onToolCall });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    session.sendText('answer 4');
    await waitFor(() => said().some((line) => line.includes('Question two.')));
    expect(onToolCall.mock.calls[0]?.[0]?.toolCall).toMatchObject({
      function: { name: 'submit_answer', arguments: '{"answer":"4"}' },
    });
    expect(server.stats.voice.received.at(-1)).toMatchObject({
      type: 'tool-result',
      result: { saved: true, say: 'Question two.' },
    });
    expect(said().slice(-2)).toEqual(['agent: Saved "4".', 'agent: Question two.']);
  });

  it('a failing tool is reported to the agent, which says so', async () => {
    const { session, snap, said } = call({
      onToolCall: () => {
        throw new Error('an answer is required');
      },
    });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    session.sendText('answer nothing');
    await waitFor(() => said().some((line) => line.includes("didn't work")));
    expect(said().at(-1)).toBe("agent: That didn't work: an answer is required.");
  });

  it('ends when the agent says goodbye, without reconnecting', async () => {
    const onEnd = vi.fn();
    const { session, snap, said, url } = call({ onEnd });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    session.sendText('bye');
    await waitFor(() => snap().status === 'ended');
    expect(snap().end).toEqual({ by: 'agent', reason: 'user-stopped' });
    expect(said().at(-1)).toBe('agent: Okay, goodbye!');
    await new Promise((r) => setTimeout(r, 100));
    expect(url).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('reconnects after a drop and calls onReady again', async () => {
    const onReady = vi.fn();
    const { session, snap, url } = call({ onReady, reconnect: { delays: [10] } });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    session.sendText('drop');
    await waitFor(() => snap().status === 'reconnecting');
    await waitFor(() => snap().status === 'connected');
    expect(url).toHaveBeenCalledTimes(2);
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it('retries a connection that drops before ready', async () => {
    const { session, snap, url } = call({ scenario: 'flaky', reconnect: { delays: [10] } });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    expect(url).toHaveBeenCalledTimes(2);
  });

  it('gives up after the retries when the agent refuses', async () => {
    const onError = vi.fn();
    const { session, snap, url } = call({
      scenario: 'refuse',
      onError,
      reconnect: { attempts: 2, delays: [5] },
    });
    await session.connect();
    await waitFor(() => snap().status === 'error');
    expect(url).toHaveBeenCalledTimes(3);
    expect(snap().error).toContain('4001');
    expect(onError.mock.calls[0]?.[0]).toMatchObject({ code: 'CONNECTION_FAILED' });
  });

  it('times out an agent that never gets ready', async () => {
    const { session, snap } = call({ scenario: 'silent', readyTimeout: 100, reconnect: false });
    await session.connect();
    await waitFor(() => snap().status === 'error');
    expect(snap().error).toContain('did not get ready');
  });

  it('streams the microphone and the agent hears a turn', async () => {
    const fakeMic = { getTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream;
    const { session, audio, snap, said } = call({ microphone: async () => fakeMic });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    const before = server.stats.voice.audioBytes;

    audio.speak(600, true);
    audio.speak(900, false);
    await waitFor(() => said().some((line) => line.startsWith('agent: I heard about')));
    expect(server.stats.voice.audioBytes - before).toBe(75 * 640);
    expect(said()).toContain('user: (about 0.6 s of speech)');
  });

  it('talking over the agent interrupts it and drops queued audio', async () => {
    // Real-ish pacing, so the long reply is still playing when the user talks.
    const paced = await startServer({ voicePaceMs: 20 });
    const fakeMic = { getTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream;
    const { session, audio, snap } = call({
      url: () => `${paced.voiceUrl}?scenario=agent`,
      microphone: async () => fakeMic,
    });
    try {
      await session.connect();
      await waitFor(() => snap().status === 'connected');
      session.sendText('long');
      await waitFor(() => snap().agentState === 'speaking');
      audio.speak(100, true);
      await waitFor(() => audio.flushes > 0);
      expect(snap().agentState).toBe('listening');
      expect(snap().transcript.at(-1)).toMatchObject({ role: 'agent', final: true });
    } finally {
      session.disconnect();
      await paced.close();
    }
  });

  it('push-to-talk sends no audio while muted and ends the turn on release', async () => {
    const fakeMic = { getTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream;
    const { session, audio, snap, said } = call({
      microphone: async () => fakeMic,
      micMode: 'push-to-talk',
    });
    await session.connect();
    await waitFor(() => snap().status === 'connected');
    const before = server.stats.voice.audioBytes;
    audio.speak(200, true);
    await new Promise((r) => setTimeout(r, 30));
    expect(server.stats.voice.audioBytes).toBe(before);

    session.setMicEnabled(true);
    audio.speak(400, true);
    session.setMicEnabled(false);
    await waitFor(() => said().some((line) => line.startsWith('agent: I heard about')));
    expect(said()).toContain('user: (about 0.4 s of speech)');
  });
});
