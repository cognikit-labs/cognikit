import type { VoiceAudio } from './audio.js';
import type { VoiceClientEvent, VoiceServerEvent } from './types.js';

/** What a voice transport needs to open one connection. */
export interface VoiceConnectRequest {
  url: string;
  /** The microphone, or `null` when the app doesn't use one. */
  microphone: MediaStream | null;
  /** Audio input and output for transports that move raw audio (WebSocket), or `null`. */
  audio: VoiceAudio | null;
  /** Extra HTTP headers, for transports that make an HTTP request (WebRTC's offer). */
  headers?: Record<string, string>;
  /** Aborts connecting. */
  signal: AbortSignal;
  /** Every event from the agent, in order. May be called before `connect` resolves. */
  onEvent: (event: VoiceServerEvent) => void;
  /** The connection closed (not called after `VoiceConnection.close()`). */
  onClose: (info: { reason: string }) => void;
}

/** One open connection to the voice agent. */
export interface VoiceConnection {
  send(event: VoiceClientEvent): void;
  /** Send the microphone (true) or not (false). */
  setMicEnabled(enabled: boolean): void;
  close(): void;
}

/**
 * Carries one voice call. `connect` resolves once events can be sent, and
 * rejects if the connection fails before that. Set `retryable: false` on the
 * error to stop the session from trying again.
 */
export interface VoiceTransport {
  connect(request: VoiceConnectRequest): Promise<VoiceConnection>;
}

export function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}
