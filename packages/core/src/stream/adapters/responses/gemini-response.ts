/** Gemini non-streaming response → stream chunks. The body has the same shape as a stream event, so this reuses the stream decoder. */

import type { StreamChunk } from '../../../types.js';
import { decodeGeminiChunk } from '../gemini.js';

export function decodeGeminiResponse(payload: Record<string, unknown>): StreamChunk[] | null {
  return decodeGeminiChunk({ event: '', data: JSON.stringify(payload) });
}
