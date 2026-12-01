/**
 * Adapter registry. Each event is offered to the adapters in order; the
 * first to recognize it wins. An adapter returns `null` (not my format),
 * `[]` (mine, nothing to emit — e.g. a ping), or one or more chunks.
 */

import type { StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';
import { decodeAnthropicChunk } from './anthropic.js';
import { decodeCogniKitChunk } from './cognikit.js';
import { decodeGeminiChunk } from './gemini.js';
import { decodeOpenAIChunk } from './openai.js';

/** Maps an SSE event to chunks, or `null` if the format isn't its own. */
export type StreamDecoder = (event: SSEEvent) => StreamChunk[] | null;

const ADAPTERS: StreamDecoder[] = [
  decodeOpenAIChunk,
  decodeAnthropicChunk,
  decodeGeminiChunk,
  decodeCogniKitChunk,
];

/** Decode one SSE event. An event no adapter recognizes becomes an `UNKNOWN_FORMAT` error chunk. */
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
