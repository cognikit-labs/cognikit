/**
 * CogniKit native non-streaming response adapter.
 *
 * The native non-streaming response body mirrors `ChatResponse`'s shape:
 * `{ message: { content, toolCalls? }, finishReason?, usage? }`.
 */

import type { FinishChunk, StreamChunk, ToolCall } from '../../../types.js';

export function decodeCogniKitResponse(payload: Record<string, unknown>): StreamChunk[] | null {
  const message = payload.message as Record<string, unknown> | undefined;
  if (!message || typeof message !== 'object') return null;

  const results: StreamChunk[] = [];

  const content = message.content as string | undefined;
  if (content) {
    results.push({ type: 'text-delta', textDelta: content });
  }

  const toolCalls = message.toolCalls as ToolCall[] | undefined;
  for (const toolCall of toolCalls ?? []) {
    results.push({ type: 'tool-call', toolCall });
  }

  results.push({
    type: 'finish',
    finishReason: (payload.finishReason as FinishChunk['finishReason']) ?? 'stop',
    usage: payload.usage as FinishChunk['usage'],
  });

  return results;
}
