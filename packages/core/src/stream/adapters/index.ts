/**
 * Adapter registry — auto-detects stream format and routes to the
 * appropriate decoder.
 *
 * Adapters are tried in order. The first adapter that recognizes the event
 * wins. Each adapter handles its own JSON parsing and returns:
 * - `null` — "not my format, let the next adapter try"
 * - `[]` — "recognized my format, deliberately nothing to emit" (e.g. a
 *   keepalive, a ping, or a content-block-stop marker)
 * - `[chunk, ...]` — one or more StreamChunks decoded from this one event
 *   (a single SSE event can carry multiple chunks, e.g. parallel tool calls
 *   or multiple completion choices in one payload)
 */

import type { StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';
import { decodeAnthropicChunk } from './anthropic.js';
import { decodeCogniKitChunk } from './cognikit.js';
import { decodeGeminiChunk } from './gemini.js';
import { decodeOpenAIChunk } from './openai.js';

/** A decoder maps a parsed SSE event to zero or more StreamChunks, or null to skip. */
export type StreamDecoder = (event: SSEEvent) => StreamChunk[] | null;

/** Registered adapters tried in priority order. */
const ADAPTERS: StreamDecoder[] = [
  decodeOpenAIChunk,
  decodeAnthropicChunk,
  decodeGeminiChunk,
  decodeCogniKitChunk,
];

/**
 * Decode an SSE event into zero or more StreamChunks using the adapter registry.
 *
 * Adapters are tried in registration order. The first adapter that
 * recognizes the event (returns non-`null`) wins — including when it
 * recognizes the event but has nothing to emit (`[]`). If no adapter
 * recognizes the event at all, a single error chunk is returned (the
 * stream never crashes from unknown formats).
 */
export function decodeChunk(event: SSEEvent): StreamChunk[] {
  for (const adapter of ADAPTERS) {
    try {
      const result = adapter(event);
      if (result !== null) return result;
    } catch {
      // Adapter couldn't parse — try next
    }
  }

  return [
    {
      type: 'error',
      error: `Unrecognized stream format — data: ${event.data.slice(0, 100)}`,
      code: 'UNKNOWN_FORMAT',
    },
  ];
}
