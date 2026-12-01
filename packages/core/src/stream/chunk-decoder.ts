/**
 * SSE events in, typed `StreamChunk`s out. Each event goes through the
 * provider adapters (auto-detected), then through per-stream fix-ups that
 * need state across events.
 */

import type { CompletionUsage, StreamChunk } from '../types.js';
import { decodeChunk } from './adapters/index.js';
import { parseSSEStream } from './sse-parser.js';
import type { SSEEvent } from './sse-parser.js';

/**
 * Rewrite `tool-call-delta` ids to the real call id. Some providers send the
 * id only on a call's first chunk; later deltas carry just a slot key
 * (`providerIndex`). This lives here, one per stream, because adapters are
 * stateless and shared by all concurrent streams.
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
 * Per-stream fix-ups:
 * - Drop the `finish` decoded from OpenAI's `[DONE]` when a real finish
 *   already arrived; its generic `'stop'` would hide e.g. `'tool-calls'`.
 * - Anthropic sends input tokens in `message_start` and usually only output
 *   tokens in `message_delta`; fill the finish usage's missing input tokens.
 */
function createStreamNormalizer(): (event: SSEEvent, chunks: StreamChunk[]) => StreamChunk[] {
  let sawFinish = false;
  let startPromptTokens = 0;

  return (event, chunks) => {
    const isDoneSentinel = event.data.trim() === '[DONE]';
    const out: StreamChunk[] = [];
    for (const chunk of chunks) {
      if (chunk.type === 'metadata' && chunk.metadata.provider === 'anthropic') {
        const usage = chunk.metadata.usage as CompletionUsage | undefined;
        if (usage?.promptTokens) startPromptTokens = usage.promptTokens;
      }
      if (chunk.type === 'finish') {
        if (isDoneSentinel && sawFinish) continue;
        sawFinish = true;
        if (chunk.usage && chunk.usage.promptTokens === 0 && startPromptTokens > 0) {
          out.push({
            ...chunk,
            usage: {
              promptTokens: startPromptTokens,
              completionTokens: chunk.usage.completionTokens,
              totalTokens: startPromptTokens + chunk.usage.completionTokens,
            },
          });
          continue;
        }
      }
      out.push(chunk);
    }
    return out;
  };
}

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
  const resolveToolCallIds = createToolCallIdResolver();
  const normalize = createStreamNormalizer();
  for await (const event of parseSSEStream(stream, signal)) {
    for (const chunk of normalize(event, resolveToolCallIds(decodeChunk(event)))) {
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
