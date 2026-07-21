/**
 * CogniKit stream chunk decoder.
 *
 * Maps raw SSE events into the typed StreamChunk discriminated union.
 * This is the bridge between the protocol-level SSE parser and the
 * application-level streaming API.
 *
 * Key responsibilities:
 * 1. Parse JSON from SSE `data` fields
 * 2. Validate that each event maps to a known StreamChunk type
 * 3. Yield error chunks for malformed data (without crashing the stream)
 * 4. Support incremental tool-call-delta accumulation
 */

import type { CompletionUsage, FinishChunk, StreamChunk, ToolCall, ToolResult } from '../types.js';
import { parseSSEStream } from './sse-parser.js';
import type { SSEEvent } from './sse-parser.js';

/**
 * Attempt to parse an SSE event's data field as a StreamChunk.
 *
 * Returns an ErrorChunk if the data is not valid JSON or doesn't
 * match a known chunk type.
 */
function decodeEvent(event: SSEEvent): StreamChunk {
  // Parse the JSON payload
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return {
      type: 'error',
      error: `Invalid JSON in SSE data: ${event.data.slice(0, 100)}`,
      code: 'PARSE_ERROR',
    };
  }

  const { type, ...rest } = payload as { type?: unknown } & Record<string, unknown>;

  // Validate the `type` field
  if (typeof type !== 'string') {
    return {
      type: 'error',
      error: 'SSE data missing `type` field or `type` is not a string',
      code: 'INVALID_TYPE',
    };
  }

  // Route to the correct chunk type, with proper type assertions
  switch (type) {
    case 'text-delta':
      return {
        type: 'text-delta',
        textDelta: String(rest.textDelta ?? ''),
      };

    case 'tool-call-delta':
      return {
        type: 'tool-call-delta',
        toolCallId: String(rest.toolCallId ?? ''),
        delta: String(rest.delta ?? ''),
      };

    case 'tool-call':
      return {
        type: 'tool-call',
        toolCall: rest.toolCall as ToolCall,
      };

    case 'tool-result':
      return {
        type: 'tool-result',
        toolResult: rest.toolResult as ToolResult,
      };

    case 'error':
      return {
        type: 'error',
        error: String(rest.error ?? 'Unknown error'),
        code: rest.code ? String(rest.code) : undefined,
      };

    case 'finish':
      return {
        type: 'finish',
        finishReason: (rest.finishReason as FinishChunk['finishReason']) ?? 'stop',
        usage: rest.usage as CompletionUsage | undefined,
      };

    case 'metadata':
      return {
        type: 'metadata',
        metadata: (rest.metadata ?? rest) as Record<string, unknown>,
      };

    default:
      return {
        type: 'error',
        error: `Unknown stream chunk type: "${type}"`,
        code: 'UNKNOWN_TYPE',
      };
  }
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
  for await (const event of parseSSEStream(stream, signal)) {
    yield decodeEvent(event);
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
