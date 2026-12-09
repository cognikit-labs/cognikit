/**
 * Decoding of voice agent events (docs/voice-protocol.md). Strict about
 * required fields, lenient about the rest: an off-spec event becomes an
 * `error` event (`INVALID_EVENT`), an unknown type is skipped.
 */

import { decodeToolCall } from '../stream/protocol.js';
import type { VoiceServerEvent } from './types.js';

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';

function invalid(reason: string, raw: string): VoiceServerEvent {
  return {
    type: 'error',
    error: `Invalid event from voice agent: ${reason} — ${raw.slice(0, 100)}`,
    code: 'INVALID_EVENT',
  };
}

/** Decode one parsed JSON event. Returns `[]` for types this version doesn't know. */
export function decodeVoiceEvent(
  payload: unknown,
  raw = JSON.stringify(payload) ?? '',
): VoiceServerEvent[] {
  if (!isObject(payload)) return [invalid('expected a JSON object', raw)];
  if (!isString(payload.type)) return [invalid('missing "type"', raw)];

  switch (payload.type) {
    case 'ready': {
      const rate = payload.outputSampleRate;
      return [
        {
          type: 'ready',
          ...(typeof rate === 'number' && rate > 0 ? { outputSampleRate: rate } : {}),
        },
      ];
    }
    case 'user-transcript':
      if (!isString(payload.text)) return [invalid('user-transcript needs "text"', raw)];
      return [{ type: 'user-transcript', text: payload.text, final: payload.final !== false }];
    case 'agent-transcript':
      if (!isString(payload.text)) return [invalid('agent-transcript needs "text"', raw)];
      return [{ type: 'agent-transcript', text: payload.text }];
    case 'agent-started-speaking':
    case 'agent-stopped-speaking':
    case 'user-started-speaking':
    case 'user-stopped-speaking':
    case 'interrupt':
      return [{ type: payload.type }];
    case 'tool-call': {
      const call = decodeToolCall(payload.toolCall);
      if (!call)
        return [invalid('tool-call needs "toolCall.id" and "toolCall.function.name"', raw)];
      return [{ type: 'tool-call', toolCall: call }];
    }
    case 'message':
      return [{ type: 'message', data: payload.data }];
    case 'error':
      return [
        {
          type: 'error',
          error: isString(payload.error) ? payload.error : 'Unknown error',
          ...(isString(payload.code) ? { code: payload.code } : {}),
        },
      ];
    case 'end':
      return [{ type: 'end', ...(isString(payload.reason) ? { reason: payload.reason } : {}) }];
    default:
      return [];
  }
}

/** Decode one JSON text message. Never throws. */
export function decodeVoiceMessage(text: string): VoiceServerEvent[] {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return [
      {
        type: 'error',
        error: `Invalid JSON from voice agent: ${text.slice(0, 100)}`,
        code: 'PARSE_ERROR',
      },
    ];
  }
  return decodeVoiceEvent(payload, text);
}
