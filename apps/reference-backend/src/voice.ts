/**
 * A scripted voice agent speaking the CogniKit voice protocol
 * (docs/voice-protocol.md) over WebSocket. No speech recognition or
 * synthesis: it "speaks" a tone while sending the words as `agent-transcript`,
 * notices speech in the microphone audio by its loudness, and understands
 * typed `text`:
 *
 * - `answer <anything>`: calls the page's `submit_answer` tool and reports the result.
 * - `long`: a long reply, to try talking over it (barge-in).
 * - `stop` / `bye`: says goodbye, sends `end` and closes.
 * - `drop`: closes the connection without `end`, so the client reconnects.
 * - anything else: repeats it.
 *
 * A page `message` with a `say` string is read aloud (like a page telling the
 * agent what is on screen). Scenarios (`?scenario=` on the URL):
 * `agent` (default), `refuse` (closes at once with 4001), `silent` (never
 * sends `ready`), `flaky` (every other connection drops before `ready`).
 */

import type { WebSocketConnection } from './websocket.js';

export const VOICE_SCENARIOS = ['agent', 'refuse', 'silent', 'flaky'] as const;
export type VoiceScenario = (typeof VOICE_SCENARIOS)[number];

export const VOICE_INPUT_RATE = 16_000;
export const VOICE_OUTPUT_RATE = 24_000;
/** Each audio frame the agent sends holds this much audio. */
const CHUNK_MS = 100;
/** Microphone loudness (RMS, 0–1) that counts as speech. */
const SPEECH_RMS = 0.02;
/** Silence that ends the user's turn. */
const END_OF_TURN_MS = 800;
const TOOL_TIMEOUT_MS = 20_000;

/** What tests can check about voice calls. */
export interface VoiceStats {
  connections: number;
  /** Microphone audio received, in bytes. */
  audioBytes: number;
  /** The last `start` event. */
  lastStart: unknown;
  /** Every `tool-result` and `message` the agent received, in order. */
  received: Array<Record<string, unknown>>;
}

export function pickVoiceScenario(requested: unknown): VoiceScenario {
  return (VOICE_SCENARIOS as readonly string[]).includes(String(requested))
    ? (requested as VoiceScenario)
    : 'agent';
}

/** `ms` of a soft beeping tone, PCM16 mono at 24 kHz: one beep per 250 ms "syllable". */
export function tone(ms: number, offsetMs = 0): Buffer {
  const samples = Math.round((VOICE_OUTPUT_RATE * ms) / 1000);
  const out = Buffer.alloc(samples * 2);
  const start = Math.round((VOICE_OUTPUT_RATE * offsetMs) / 1000);
  for (let i = 0; i < samples; i++) {
    const t = (start + i) / VOICE_OUTPUT_RATE;
    const syllable = (t % 0.25) / 0.25;
    const envelope = Math.sin(Math.PI * syllable) ** 2;
    out.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 330 * t) * envelope * 0.15 * 0x7fff), i * 2);
  }
  return out;
}

function rms(pcm: Buffer): number {
  const n = Math.floor(pcm.length / 2);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const s = pcm.readInt16LE(i * 2) / 0x8000;
    sum += s * s;
  }
  return Math.sqrt(sum / n);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run one voice call on `ws`. `paceMs` is the wait between 100 ms audio
 * frames: 100 plays in real time; tests use less.
 */
export function serveVoice(
  ws: WebSocketConnection,
  scenario: VoiceScenario,
  stats: VoiceStats,
  options: { paceMs: number; isFlakyFailure: () => boolean },
): void {
  stats.connections++;
  if (scenario === 'refuse') {
    ws.close(4001, 'token expired');
    return;
  }

  const send = (event: Record<string, unknown>) => ws.send(JSON.stringify(event));
  let started = false;
  /** Bumped to cut off the current speech (barge-in, or the call ending). */
  let speechId = 0;
  let speaking = false;
  /** Speech runs one after another. */
  let queue: Promise<void> = Promise.resolve();
  const toolResults = new Map<string, (result: Record<string, unknown>) => void>();
  let toolCount = 0;

  // Turn detection on the microphone audio.
  let userSpeaking = false;
  let speechMs = 0;
  let silenceMs = 0;

  async function speakNow(text: string, ms: number): Promise<void> {
    const id = ++speechId;
    speaking = true;
    send({ type: 'agent-started-speaking' });
    send({ type: 'agent-transcript', text });
    for (let sent = 0; sent < ms; sent += CHUNK_MS) {
      if (id !== speechId || !ws.open) return;
      ws.sendBinary(tone(Math.min(CHUNK_MS, ms - sent), sent));
      await wait(options.paceMs);
    }
    if (id !== speechId) return;
    speaking = false;
    send({ type: 'agent-stopped-speaking' });
  }

  function say(text: string, ms = Math.min(4000, Math.max(600, text.split(/\s+/).length * 250))) {
    queue = queue.then(() => speakNow(text, ms));
    return queue;
  }

  /** The user talked over the agent: stop speaking. */
  function bargeIn(): void {
    if (!speaking) return;
    speechId++;
    speaking = false;
    queue = Promise.resolve();
    send({ type: 'interrupt' });
    send({ type: 'agent-stopped-speaking' });
  }

  function callTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = `call_${++toolCount}`;
    send({
      type: 'tool-call',
      toolCall: { id, function: { name, arguments: JSON.stringify(args) } },
    });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        toolResults.delete(id);
        resolve({ error: { message: 'the page did not answer' } });
      }, TOOL_TIMEOUT_MS);
      toolResults.set(id, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
    });
  }

  async function userTurn(text: string): Promise<void> {
    const command = text.trim().toLowerCase();
    const answer = /^answer\s+(.+)$/i.exec(text.trim());
    if (answer) {
      const reply = await callTool('submit_answer', { answer: answer[1] });
      const error = reply.error as { message?: string } | undefined;
      if (error) {
        await say(`That didn't work: ${error.message ?? 'unknown error'}.`);
        return;
      }
      const result = reply.result as { say?: unknown } | undefined;
      await say(`Saved "${answer[1]}".`);
      if (typeof result?.say === 'string') await say(result.say);
      return;
    }
    if (command === 'long') {
      await say(
        'This is a long answer, so you can try talking over me, or tapping the microphone, to interrupt it.',
        6000,
      );
      return;
    }
    if (command === 'stop' || command === 'bye') {
      await say('Okay, goodbye!');
      send({ type: 'end', reason: 'user-stopped' });
      ws.close(1000, 'call ended');
      return;
    }
    if (command === 'drop') {
      ws.close(1011, 'simulated drop');
      return;
    }
    await say(`You said: ${text}.`);
  }

  function endOfSpeech(): void {
    if (!userSpeaking) return;
    userSpeaking = false;
    const seconds = (speechMs / 1000).toFixed(1);
    speechMs = 0;
    silenceMs = 0;
    send({ type: 'user-stopped-speaking' });
    send({ type: 'user-transcript', text: `(about ${seconds} s of speech)`, final: true });
    void say(`I heard about ${seconds} seconds of speech. Type a message to try more.`);
  }

  ws.onBinary = (pcm) => {
    if (!started) return;
    stats.audioBytes += pcm.length;
    const ms = (pcm.length / 2 / VOICE_INPUT_RATE) * 1000;
    if (rms(pcm) >= SPEECH_RMS) {
      if (!userSpeaking) {
        userSpeaking = true;
        bargeIn();
        send({ type: 'user-started-speaking' });
      }
      speechMs += ms;
      silenceMs = 0;
    } else if (userSpeaking) {
      silenceMs += ms;
      if (silenceMs >= END_OF_TURN_MS) endOfSpeech();
    }
  };

  ws.onMessage = (text) => {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(text);
    } catch {
      send({ type: 'error', error: 'Bad event: invalid JSON', code: 'BAD_EVENT' });
      return;
    }
    switch (event.type) {
      case 'start':
        stats.lastStart = event;
        started = true;
        if (scenario === 'silent') return;
        if (scenario === 'flaky' && options.isFlakyFailure()) {
          ws.close(1011, 'busy, try again');
          return;
        }
        send({ type: 'ready', outputSampleRate: VOICE_OUTPUT_RATE });
        return;
      case 'text':
        if (typeof event.text !== 'string') return;
        bargeIn();
        void userTurn(event.text);
        return;
      case 'mute':
        // Push-to-talk: releasing the button ends the turn.
        if (event.muted === true) endOfSpeech();
        return;
      case 'message': {
        stats.received.push(event);
        const data = event.data as { say?: unknown } | undefined;
        if (typeof data?.say === 'string') {
          bargeIn();
          void say(data.say);
        }
        return;
      }
      case 'tool-result': {
        stats.received.push(event);
        const resolve = toolResults.get(String(event.toolCallId));
        toolResults.delete(String(event.toolCallId));
        resolve?.(event);
        return;
      }
    }
  };

  ws.onClose = () => {
    speechId++;
  };
}
