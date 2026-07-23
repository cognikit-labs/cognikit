/**
 * CogniKit stream chunk decoder.
 *
 * Maps raw SSE events into the typed StreamChunk discriminated union
 * using the adapter registry. Provider formats (OpenAI, CogniKit) are
 * auto-detected — no configuration needed.
 *
 * Key responsibilities:
 * 1. Delegate SSE events to the adapter registry
 * 2. Yield error chunks for unrecognized formats (without crashing the stream)
 * 3. Support AbortSignal for mid-stream cancellation
 */

import type { StreamChunk } from '../types.js';
import { decodeChunk } from './adapters/index.js';
import { parseSSEStream } from './sse-parser.js';

/**
 * Some providers only send a tool call's real `id` on the first chunk of
 * that call; subsequent argument-delta chunks carry only a provider-local
 * correlation key (`providerIndex` — e.g. OpenAI's `tool_calls[].index`,
 * Anthropic's content block `index`). Adapters are stateless, per-event
 * functions shared across all concurrent streams, so this resolution can't
 * live inside them — a module-level map would leak correlation state
 * across unrelated simultaneous chats.
 *
 * This resolver is instantiated once per `readStreamChunks()` call (i.e.
 * once per HTTP response stream, matching `ParserState`'s per-stream
 * lifetime in `sse-parser.ts`) and rewrites `tool-call-delta` chunks to use
 * the real id captured from the corresponding `tool-call` chunk.
 */
function createToolCallIdResolver(): (chunks: StreamChunk[]) => StreamChunk[] {
  const idByProviderIndex = new Map<string, string>();

  return (chunks) =>
    chunks.map((chunk) => {
      if (chunk.type === 'tool-call' && chunk.providerIndex) {
        idByProviderIndex.set(chunk.providerIndex, chunk.toolCall.id);
      }
      if (chunk.type === 'tool-call-delta' && chunk.providerIndex) {
        const resolvedId = idByProviderIndex.get(chunk.providerIndex);
        if (resolvedId && resolvedId !== chunk.toolCallId) {
          return { ...chunk, toolCallId: resolvedId };
        }
      }
      return chunk;
    });
}

/**
 * Read and decode a streaming response into typed StreamChunk objects.
 *
 * This is the high-level API for consuming CogniKit streaming responses.
 * It combines SSE parsing with chunk type decoding, handling malformed
 * events gracefully by yielding error chunks (never throwing).
 *
 * @param stream - The Response body (ReadableStream<Uint8Array>)
 * @yields Typed StreamChunk events in order
 *
 * @example
 * ```ts
 * const response = await fetch('https://api.example.com/chat', {
 *   method: 'POST',
 *   headers: { 'Content-Type': 'application/json' },
 *   body: JSON.stringify({ messages: [...] }),
 * });
 *
 * for await (const chunk of readStreamChunks(response.body!)) {
 *   switch (chunk.type) {
 *     case 'text-delta':
 *       appendToUI(chunk.textDelta);
 *       break;
 *     case 'finish':
 *       console.log('Done:', chunk.finishReason);
 *       break;
 *   }
 * }
 * ```
 */
export async function* readStreamChunks(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk> {
  const resolveToolCallIds = createToolCallIdResolver();
  for await (const event of parseSSEStream(stream, signal)) {
    for (const chunk of resolveToolCallIds(decodeChunk(event))) {
      yield chunk;
    }
  }
}

/**
 * Read and decode a streaming response with a progress callback.
 *
 * Like `readStreamChunks`, but also invokes `onChunk` for each parsed chunk.
 * Useful for side-effect-driven architectures where you want to update state
 * without manually iterating.
 *
 * @param stream - The Response body
 * @param onChunk - Called for every successfully decoded chunk
 * @yields Typed StreamChunk events
 */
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

/**
 * Consume an entire streaming response and collect all chunks into an array.
 *
 * Useful for testing, or for scenarios where you want to process the entire
 * stream at once rather than incrementally.
 *
 * @param stream - The Response body
 * @param signal - Optional AbortSignal for cancellation
 * @returns Array of all chunks in order
 */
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
