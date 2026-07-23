/**
 * Google Gemini non-streaming response adapter.
 *
 * Gemini's non-streaming `generateContent` response body has the exact
 * same shape as one complete streaming chunk (a `candidates` array) — so
 * this delegates directly to the streaming decoder instead of duplicating
 * its candidate/part-parsing logic, wrapping the already-parsed payload
 * back into an `SSEEvent`-shaped object.
 */

import type { StreamChunk } from '../../../types.js';
import { decodeGeminiChunk } from '../gemini.js';

export function decodeGeminiResponse(payload: Record<string, unknown>): StreamChunk[] | null {
  return decodeGeminiChunk({ event: '', data: JSON.stringify(payload) });
}
