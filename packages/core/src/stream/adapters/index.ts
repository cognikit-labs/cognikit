/**
 * Adapter registry — auto-detects stream format and routes to the
 * appropriate decoder.
 *
 * Adapters are tried in order. The first adapter that returns a non-null
 * result wins. Each adapter handles its own JSON parsing and returns
 * null for events it doesn't recognize (allowing the next adapter to try).
 */

import type { StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';
import { decodeAnthropicChunk } from './anthropic.js';
import { decodeCogniKitChunk } from './cognikit.js';
import { decodeGeminiChunk } from './gemini.js';
import { decodeOpenAIChunk } from './openai.js';

/** A decoder maps a parsed SSE event to a StreamChunk, or null to skip. */
export type StreamDecoder = (event: SSEEvent) => StreamChunk | null;

/** Registered adapters tried in priority order. */
const ADAPTERS: StreamDecoder[] = [
  decodeOpenAIChunk,
  decodeAnthropicChunk,
  decodeGeminiChunk,
  decodeCogniKitChunk,
];

/**
 * Decode an SSE event into a StreamChunk using the adapter registry.
 *
 * Adapts are tried in registration order. The first adapter that returns
 * a non-null chunk wins. If no adapter recognizes the event, an error
 * chunk is returned (the stream never crashes from unknown formats).
 */
export function decodeChunk(event: SSEEvent): StreamChunk {
  for (const adapter of ADAPTERS) {
    try {
      const result = adapter(event);
      if (result) return result;
    } catch {
      // Adapter couldn't parse — try next
    }
  }

  return {
    type: 'error',
    error: `Unrecognized stream format — data: ${event.data.slice(0, 100)}`,
    code: 'UNKNOWN_FORMAT',
  };
}
