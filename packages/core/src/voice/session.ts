/**
 * A voice call with a voice agent backend, with no framework dependency:
 * the microphone, the connection (WebSocket or WebRTC), transcripts, tool
 * calls the agent asks the page to run, and reconnecting after a drop.
 * `useVoice` only subscribes React to it.
 */

import { generateId } from '../id.js';
import { isWebSocketUrl } from '../stream/websocket.js';
import type { ToolCall } from '../types.js';
import { INPUT_SAMPLE_RATE, type VoiceAudio, createBrowserAudio, hasWebAudio } from './audio.js';
import type { VoiceConnection, VoiceTransport } from './transport.js';
import type {
  AgentState,
  VoiceEnd,
  VoiceError,
  VoiceServerEvent,
  VoiceStatus,
  VoiceTurn,
} from './types.js';
import { webRtcVoiceTransport } from './webrtc.js';
import { webSocketVoiceTransport } from './websocket.js';

/** Sends to the agent during a call. Both return false when not connected. */
export interface VoiceCallHelpers {
  /** Send an app-defined `message` event. */
  sendMessage: (data: unknown) => boolean;
  /** Send typed input; the agent treats it like speech. Added to the transcript. */
  sendText: (text: string) => boolean;
}

export interface VoiceReconnectOptions {
  /** Tries after a drop before giving up. Reset once a try reaches `ready`. Default 3. */
  attempts?: number;
  /** Wait before each try, in ms; the last value repeats. Default `[1000, 3000, 10000]`. */
  delays?: number[];
}

/** Options for `useVoice` (and the session behind it). */
export interface VoiceOptions {
  /**
   * Where the voice agent is: `ws(s)://` for WebSocket, `http(s)://` for a
   * WebRTC offer endpoint. A function runs before every connection,
   * including reconnects, e.g. to create a backend session with a fresh
   * token. An error from it with `retryable: false` stops trying.
   */
  url: string | (() => string | Promise<string>);
  /** Use a custom or configured transport. Default: chosen by the URL. */
  transport?: VoiceTransport;
  /** Headers for the WebRTC offer request. */
  headers?: Record<string, string>;
  /**
   * Use the microphone (default `true`: asks for permission on `connect`),
   * don't (`false`: text and agent audio only), or supply the stream. The
   * session stops the stream's tracks when the call ends.
   */
  microphone?: boolean | (() => Promise<MediaStream>);
  /**
   * `open` (default): the microphone is on during the call.
   * `push-to-talk`: it starts muted, the app turns it on with
   * `setMicEnabled(true)`, and it mutes again when the agent starts speaking.
   */
  micMode?: 'open' | 'push-to-talk';
  /** Audio input/output for WebSocket calls. Default: Web Audio in browsers; `false` for none. */
  audio?: VoiceAudio | false;
  /** Sent to the agent in every `start` event. */
  metadata?: Record<string, unknown>;
  /** Reconnecting after a drop. `false` turns it off. */
  reconnect?: false | VoiceReconnectOptions;
  /** How long a try may take to reach `ready`, in ms, before it counts as failed. Default 15000. */
  readyTimeout?: number;
  /** The agent is ready: after the first connection and after every reconnect. Send the page's state here. */
  onReady?: (call: VoiceCallHelpers) => void;
  /**
   * The agent asks the page to do something. Return the result to send back;
   * return `undefined` to answer later with `addToolResult`. A thrown error is
   * sent back as the tool's error.
   */
  onToolCall?: (args: { toolCall: ToolCall }) => unknown | Promise<unknown>;
  /** An app-defined `message` from the agent. */
  onMessage?: (data: unknown) => void;
  /** Every event from the agent, for logging. */
  onEvent?: (event: VoiceServerEvent) => void;
  /** The call is over for good (no reconnect follows). */
  onEnd?: (end: VoiceEnd) => void;
  /** Something failed: the call couldn't start, or the agent reported an error. */
  onError?: (error: VoiceError) => void;
}

/** What `useVoice` renders from. */
export interface VoiceSnapshot {
  status: VoiceStatus;
  /** While connected: what the agent is doing. */
  agentState: AgentState | null;
  /** The conversation so far, across reconnects. */
  transcript: VoiceTurn[];
  /** Whether the microphone is sent to the agent. */
  micEnabled: boolean;
  /** Why the call failed, when `status` is `error`. */
  error: string | null;
  /** How the call ended, when `status` is `ended`. */
  end: VoiceEnd | null;
  /** Tool calls waiting for `addToolResult`. */
  pendingToolCalls: ToolCall[];
}

export interface VoiceSession extends VoiceCallHelpers {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => VoiceSnapshot;
  /** Start a call. Call it from a user gesture (a click) so the browser allows audio. */
  connect: () => Promise<void>;
  /** End the call. */
  disconnect: () => void;
  /** Turn the microphone on or off. */
  setMicEnabled: (enabled: boolean) => void;
  /** Answer a tool call left pending by `onToolCall`. */
  addToolResult: (toolCallId: string, result: unknown) => boolean;
}

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_DELAYS = [1000, 3000, 10000];
const DEFAULT_READY_TIMEOUT = 15_000;

let sharedWebSocket: VoiceTransport | undefined;
let sharedWebRtc: VoiceTransport | undefined;

function defaultTransport(url: string): VoiceTransport {
  if (isWebSocketUrl(url)) {
    sharedWebSocket ??= webSocketVoiceTransport();
    return sharedWebSocket;
  }
  sharedWebRtc ??= webRtcVoiceTransport();
  return sharedWebRtc;
}

function voiceError(message: string, code: string): VoiceError {
  return Object.assign(new Error(message), { code });
}

function getUserMicrophone(): Promise<MediaStream> {
  const devices = (globalThis as { navigator?: Navigator }).navigator?.mediaDevices;
  if (!devices?.getUserMedia) return Promise.reject(new Error('No microphone available here'));
  return devices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

/** Join two pieces of agent speech with a space, unless one already has it. */
function joinText(a: string, b: string): string {
  if (!a) return b;
  return /\s$/.test(a) || /^\s/.test(b) ? a + b : `${a} ${b}`;
}

/**
 * Create a voice session. `getOptions` is called whenever options are
 * needed, so callers can change callbacks between renders.
 */
export function createVoiceSession(getOptions: () => VoiceOptions): VoiceSession {
  const listeners = new Set<() => void>();
  let snapshot: VoiceSnapshot | null = null;

  let status: VoiceStatus = 'idle';
  let agentState: AgentState | null = null;
  let transcript: VoiceTurn[] = [];
  let micEnabled = getOptions().micMode !== 'push-to-talk';
  let error: string | null = null;
  let end: VoiceEnd | null = null;

  // One call: from connect() until it ends.
  /** Bumped by connect() and disconnect(), so work from an older call stops. */
  let callId = 0;
  let microphone: MediaStream | null = null;
  let audio: VoiceAudio | null = null;
  /** Failed tries since the last `ready`. */
  let failures = 0;
  /** Whether this call reached `ready` at least once. */
  let wasConnected = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  // One connection: a try within the call.
  /** Bumped whenever a connection is opened or dropped, so its late callbacks are ignored. */
  let connectionId = 0;
  let connection: VoiceConnection | null = null;
  let connectAbort: AbortController | null = null;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  let ready = false;
  /** Tool calls already seen on this connection. */
  let seenToolCalls = new Set<string>();
  let pending = new Map<string, ToolCall>();

  const notify = () => {
    snapshot = null;
    for (const listener of listeners) listener();
  };

  // Transcript

  function finalizeOpenTurns(): void {
    if (transcript.some((turn) => !turn.final)) {
      transcript = transcript.map((turn) => (turn.final ? turn : { ...turn, final: true }));
    }
  }

  function userSaid(text: string, final: boolean): void {
    const last = transcript.at(-1);
    if (last?.role === 'user' && !last.final) {
      transcript = [...transcript.slice(0, -1), { ...last, text, final }];
    } else {
      finalizeOpenTurns();
      transcript = [...transcript, { id: generateId(), role: 'user', text, final }];
    }
  }

  function agentSaid(text: string): void {
    const last = transcript.at(-1);
    if (last?.role === 'agent' && !last.final) {
      transcript = [...transcript.slice(0, -1), { ...last, text: joinText(last.text, text) }];
    } else {
      finalizeOpenTurns();
      transcript = [...transcript, { id: generateId(), role: 'agent', text, final: false }];
    }
  }

  // Connection lifecycle

  /** Close the current connection (if any) and forget everything tied to it. */
  function closeConnection(): void {
    connectionId++;
    clearTimeout(readyTimer);
    connectAbort?.abort();
    connectAbort = null;
    connection?.close();
    connection = null;
    ready = false;
    agentState = null;
    seenToolCalls = new Set();
    pending = new Map();
    finalizeOpenTurns();
  }

  /**
   * Release the microphone and audio device at the end of a call. Queued agent
   * audio keeps playing when the agent ended the call (its goodbye), and stops
   * otherwise.
   */
  function release(byAgent: boolean): void {
    clearTimeout(retryTimer);
    for (const track of microphone?.getTracks() ?? []) track.stop();
    microphone = null;
    if (!byAgent) audio?.flush();
    audio?.close();
    audio = null;
  }

  function finish(next: 'ended' | 'error', detail: VoiceEnd | VoiceError): void {
    closeConnection();
    release(next === 'ended' && (detail as VoiceEnd).by === 'agent');
    status = next;
    if (next === 'ended') {
      end = detail as VoiceEnd;
      notify();
      getOptions().onEnd?.(end);
    } else {
      const err = detail as VoiceError;
      error = err.message;
      notify();
      getOptions().onError?.(err);
    }
  }

  /** The connection failed or dropped without `end`: try again, or give up. */
  function dropped(reason: string): void {
    closeConnection();
    const { reconnect } = getOptions();
    const attempts = reconnect === false ? 0 : (reconnect?.attempts ?? DEFAULT_ATTEMPTS);
    if (failures >= attempts) {
      if (wasConnected) finish('ended', { by: 'connection', reason });
      else
        finish(
          'error',
          voiceError(`Could not connect to the voice agent: ${reason}`, 'CONNECTION_FAILED'),
        );
      return;
    }
    const delays = (reconnect || undefined)?.delays ?? DEFAULT_DELAYS;
    const delay = delays[Math.min(failures, delays.length - 1)] ?? 0;
    failures++;
    status = wasConnected ? 'reconnecting' : 'connecting';
    notify();
    const id = callId;
    retryTimer = setTimeout(() => {
      if (id === callId) void open();
    }, delay);
  }

  /** Open one connection and send `start`. */
  async function open(): Promise<void> {
    const options = getOptions();
    const id = ++connectionId;
    const abort = new AbortController();
    connectAbort = abort;
    readyTimer = setTimeout(() => {
      if (id === connectionId && !ready) dropped('the voice agent did not get ready in time');
    }, options.readyTimeout ?? DEFAULT_READY_TIMEOUT);

    let opened: VoiceConnection;
    try {
      const url = typeof options.url === 'function' ? await options.url() : options.url;
      if (id !== connectionId) return;
      const transport = options.transport ?? defaultTransport(url);
      opened = await transport.connect({
        url,
        microphone,
        audio,
        ...(options.headers ? { headers: options.headers } : {}),
        signal: abort.signal,
        onEvent: (event) => {
          if (id === connectionId) handleEvent(event);
        },
        onClose: ({ reason }) => {
          if (id === connectionId) dropped(reason);
        },
      });
    } catch (err) {
      if (id !== connectionId) return;
      const e = err instanceof Error ? err : new Error(String(err));
      if ((e as { retryable?: boolean }).retryable === false) {
        finish('error', voiceError(e.message, 'CONNECTION_FAILED'));
      } else {
        dropped(e.message);
      }
      return;
    }
    if (id !== connectionId) {
      opened.close();
      return;
    }
    connection = opened;
    connectAbort = null;
    opened.setMicEnabled(micEnabled);
    opened.send({
      type: 'start',
      inputSampleRate: INPUT_SAMPLE_RATE,
      ...(options.metadata ? { metadata: options.metadata } : {}),
    });
  }

  // Events from the agent

  function handleEvent(event: VoiceServerEvent): void {
    const options = getOptions();
    options.onEvent?.(event);
    switch (event.type) {
      case 'ready':
        clearTimeout(readyTimer);
        ready = true;
        failures = 0;
        wasConnected = true;
        status = 'connected';
        agentState = 'listening';
        notify();
        options.onReady?.(helpers);
        return;
      case 'user-transcript':
        userSaid(event.text, event.final);
        if (event.final) agentState = 'thinking';
        break;
      case 'agent-transcript':
        agentSaid(event.text);
        break;
      case 'agent-started-speaking':
        agentState = 'speaking';
        if (options.micMode === 'push-to-talk' && micEnabled) setMicEnabled(false);
        break;
      case 'agent-stopped-speaking':
      case 'interrupt':
        agentState = 'listening';
        finalizeOpenTurns();
        break;
      case 'user-started-speaking':
        agentState = 'listening';
        break;
      case 'user-stopped-speaking':
        agentState = 'thinking';
        break;
      case 'tool-call':
        void runToolCall(event.toolCall);
        return;
      case 'message':
        options.onMessage?.(event.data);
        return;
      case 'error':
        options.onError?.(voiceError(event.error, event.code ?? 'AGENT_ERROR'));
        return;
      case 'end':
        finish('ended', { by: 'agent', ...(event.reason ? { reason: event.reason } : {}) });
        return;
    }
    notify();
  }

  async function runToolCall(toolCall: ToolCall): Promise<void> {
    if (seenToolCalls.has(toolCall.id)) return;
    seenToolCalls.add(toolCall.id);
    const id = connectionId;
    const { onToolCall } = getOptions();
    if (!onToolCall) {
      pending.set(toolCall.id, toolCall);
      notify();
      return;
    }
    try {
      const result = await onToolCall({ toolCall });
      if (result === undefined) {
        if (id !== connectionId) return;
        pending.set(toolCall.id, toolCall);
        notify();
        return;
      }
      reply(id, toolCall.id, { result });
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      reply(id, toolCall.id, { error: { name: e.name, message: e.message } });
    }
  }

  function reply(
    id: number,
    toolCallId: string,
    body: { result: unknown } | { error: { name: string; message: string } },
  ): boolean {
    if (id !== connectionId || !connection) return false;
    connection.send({ type: 'tool-result', toolCallId, ...body });
    if (pending.delete(toolCallId)) notify();
    return true;
  }

  // Actions

  function setMicEnabled(enabled: boolean): void {
    if (micEnabled === enabled) return;
    micEnabled = enabled;
    connection?.setMicEnabled(enabled);
    if (ready) connection?.send({ type: 'mute', muted: !enabled });
    notify();
  }

  const helpers: VoiceCallHelpers = {
    sendMessage(data) {
      if (!ready || !connection) return false;
      connection.send({ type: 'message', data });
      return true;
    },
    sendText(text) {
      if (!ready || !connection || !text) return false;
      connection.send({ type: 'text', text });
      userSaid(text, true);
      agentState = 'thinking';
      notify();
      return true;
    },
  };

  return {
    ...helpers,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot() {
      snapshot ??= {
        status,
        agentState,
        transcript,
        micEnabled,
        error,
        end,
        pendingToolCalls: [...pending.values()],
      };
      return snapshot;
    },

    async connect() {
      if (status === 'connecting' || status === 'connected' || status === 'reconnecting') return;
      const id = ++callId;
      const options = getOptions();
      status = 'connecting';
      error = null;
      end = null;
      failures = 0;
      wasConnected = false;
      micEnabled = options.micMode !== 'push-to-talk';
      notify();

      // Created first, while still inside the user's click, so the browser lets it play.
      try {
        audio =
          options.audio === false
            ? null
            : (options.audio ?? (hasWebAudio() ? createBrowserAudio() : null));
      } catch {
        audio = null;
      }

      if (options.microphone !== false) {
        try {
          const stream = await (typeof options.microphone === 'function'
            ? options.microphone()
            : getUserMicrophone());
          if (id !== callId) {
            for (const track of stream.getTracks()) track.stop();
            return;
          }
          microphone = stream;
        } catch (err) {
          if (id !== callId) return;
          const message = err instanceof Error ? err.message : String(err);
          finish('error', voiceError(`Microphone unavailable: ${message}`, 'MIC_DENIED'));
          return;
        }
      }
      await open();
    },

    disconnect() {
      if (status === 'idle' || status === 'ended' || status === 'error') return;
      callId++;
      finish('ended', { by: 'user' });
    },

    setMicEnabled,

    addToolResult(toolCallId, result) {
      if (!pending.has(toolCallId)) return false;
      return reply(connectionId, toolCallId, { result });
    },
  };
}
