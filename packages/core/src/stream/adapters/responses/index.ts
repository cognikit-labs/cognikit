/**
 * Registry for `stream: false`: decodes a complete JSON response body into
 * the same chunks a streaming response would produce.
 */

import type { StreamChunk } from '../../../types.js';
import { decodeAnthropicResponse } from './anthropic-response.js';
import { decodeCogniKitResponse } from './cognikit-response.js';
import { decodeGeminiResponse } from './gemini-response.js';
import { decodeOpenAIResponse } from './openai-response.js';

/** Maps a response body to chunks, or `null` if the format isn't its own. */
export type ResponseDecoder = (payload: Record<string, unknown>) => StreamChunk[] | null;

const RESPONSE_ADAPTERS: ResponseDecoder[] = [
  decodeOpenAIResponse,
  decodeAnthropicResponse,
  decodeGeminiResponse,
  decodeCogniKitResponse,
];

/** Decode a response body. An unknown format becomes an `UNKNOWN_FORMAT` error chunk. */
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
