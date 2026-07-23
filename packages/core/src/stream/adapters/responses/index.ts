/**
 * Non-streaming response adapter registry — the `stream: false` counterpart
 * to `../index.ts`'s streaming `StreamDecoder` registry. Auto-detects the
 * provider's non-streaming response body format and decodes it into the
 * same `StreamChunk[]` shape a streaming response would have produced.
 */

import type { StreamChunk } from '../../../types.js';
import { decodeAnthropicResponse } from './anthropic-response.js';
import { decodeCogniKitResponse } from './cognikit-response.js';
import { decodeGeminiResponse } from './gemini-response.js';
import { decodeOpenAIResponse } from './openai-response.js';

/** A response decoder maps a parsed JSON body to StreamChunks, or null if it doesn't recognize the format. */
export type ResponseDecoder = (payload: Record<string, unknown>) => StreamChunk[] | null;

const RESPONSE_ADAPTERS: ResponseDecoder[] = [
  decodeOpenAIResponse,
  decodeAnthropicResponse,
  decodeGeminiResponse,
  decodeCogniKitResponse,
];

/**
 * Decode a complete (non-streaming) response body into StreamChunks.
 *
 * Tries each adapter in order; the first that recognizes the format wins.
 * If none recognize it, returns a single `UNKNOWN_FORMAT` error chunk (the
 * pipeline never throws from an unrecognized response shape).
 */
export function decodeResponse(payload: Record<string, unknown>): StreamChunk[] {
  for (const adapter of RESPONSE_ADAPTERS) {
    try {
      const result = adapter(payload);
      if (result !== null) return result;
    } catch {
      // Adapter couldn't parse — try next
    }
  }

  return [
    {
      type: 'error',
      error: `Unrecognized response format — ${JSON.stringify(payload).slice(0, 100)}`,
      code: 'UNKNOWN_FORMAT',
    },
  ];
}
