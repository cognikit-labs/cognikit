// Types of the CogniKit voice protocol (docs/voice-protocol.md) and the voice session.

import type { ToolCall } from '../types.js';

/** An event the voice agent sends to the client. */
export type VoiceServerEvent =
  | { type: 'ready'; outputSampleRate?: number }
  | { type: 'user-transcript'; text: string; final: boolean }
  | { type: 'agent-transcript'; text: string }
  | { type: 'agent-started-speaking' }
  | { type: 'agent-stopped-speaking' }
  | { type: 'user-started-speaking' }
  | { type: 'user-stopped-speaking' }
  | { type: 'interrupt' }
  | { type: 'tool-call'; toolCall: ToolCall }
  | { type: 'message'; data: unknown }
  | { type: 'error'; error: string; code?: string }
  | { type: 'end'; reason?: string };

/** An event the client sends to the voice agent. */
export type VoiceClientEvent =
  | { type: 'start'; inputSampleRate?: number; metadata?: Record<string, unknown> }
  | {
      type: 'tool-result';
      toolCallId: string;
      result?: unknown;
      error?: { name: string; message: string };
    }
  | { type: 'message'; data: unknown }
  | { type: 'text'; text: string }
  | { type: 'mute'; muted: boolean };

/**
 * Where the call stands.
 * - `idle`: never connected.
 * - `connecting`: getting the microphone and URL, connecting, waiting for `ready`.
 * - `connected`: in a call.
 * - `reconnecting`: the connection dropped; trying again.
 * - `ended`: the call is over (see `end` for who ended it).
 * - `error`: the call couldn't start or couldn't be resumed (see `error`).
 */
export type VoiceStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'error';

/** What the agent is doing, while connected. */
export type AgentState = 'listening' | 'thinking' | 'speaking';

/** One turn of the conversation, from transcripts and typed text. */
export interface VoiceTurn {
  id: string;
  role: 'user' | 'agent';
  text: string;
  /** False while the turn may still change (interim user speech, an agent turn still speaking). */
  final: boolean;
}

/** How the call ended. */
export interface VoiceEnd {
  /** `agent`: it sent `end`. `user`: the app called `disconnect()`. `connection`: it dropped and wasn't resumed. */
  by: 'agent' | 'user' | 'connection';
  reason?: string;
}

/** An error with a machine-readable code, e.g. `MIC_DENIED`, `CONNECTION_FAILED`. */
export type VoiceError = Error & { code?: string };
