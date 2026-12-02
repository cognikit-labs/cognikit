/** SSE events in, typed `StreamChunk`s out, using the CogniKit protocol decoder. */

import type { StreamChunk } from '../types.js';
import { decodeChunk } from './protocol.js';
import { parseSSEStream } from './sse-parser.js';

/**
 * Decode a response body into stream chunks. Malformed or unknown events
 * become `error` chunks; this never throws for bad data.
 *
 * @example
 * ```ts
 * for await (const chunk of readStreamChunks(response.body!)) {
 *   if (chunk.type === 'text-delta') appendToUI(chunk.textDelta);
 * }
 * ```
 */
export async function* readStreamChunks(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk> {
  for await (const event of parseSSEStream(stream, signal)) {
    for (const chunk of decodeChunk(event)) {
      yield chunk;
    }
  }
}

/** `readStreamChunks`, also calling `onChunk` for every chunk. */
export async function* readStreamChunksWithCallback(
  stream: ReadableStream<Uint8Array>,
  onChunk: (chunk: StreamChunk) => void,
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk> {
  for await (const chunk of readStreamChunks(stream, signal)) {
    onChunk(chunk);
    yield chunk;
  }
}

/** Read the whole stream into an array (handy in tests). */
export async function collectStreamChunks(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = [];
  for await (const chunk of readStreamChunks(stream, signal)) {
    chunks.push(chunk);
  }
  return chunks;
}
