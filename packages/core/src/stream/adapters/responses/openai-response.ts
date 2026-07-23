/**
 * OpenAI-compatible non-streaming response adapter.
 *
 * Decodes a complete OpenAI Chat Completions response body (not a stream)
 * into the same `StreamChunk[]` shape the streaming adapter produces, so
 * `streamChat()`/`runChat()` behave identically regardless of transport —
 * see `stream/pipeline.ts`'s `executeRequest`.
 */

import type { StreamChunk, ToolCall } from '../../../types.js';
import { mapFinishReason, mapUsage } from '../openai.js';

export function decodeOpenAIResponse(payload: Record<string, unknown>): StreamChunk[] | null {
  const choices = payload.choices as Array<Record<string, unknown>> | undefined;
  const isOpenAI =
    payload.object === 'chat.completion' ||
    (Array.isArray(choices) && choices.some((c) => c.message));
  if (!isOpenAI || !choices) return null;

  const results: StreamChunk[] = [];

  for (const choice of choices) {
    const index = typeof choice.index === 'number' ? choice.index : undefined;
    const message = choice.message as Record<string, unknown> | undefined;

    const content = message?.content as string | undefined;
    if (content) {
      results.push({ type: 'text-delta', textDelta: content, index });
    }

    const reasoning = message?.reasoning_content as string | undefined;
    if (reasoning) {
      results.push({ type: 'reasoning-delta', textDelta: reasoning, index });
    }

    const toolCalls = message?.tool_calls as Array<Record<string, unknown>> | undefined;
    for (const tc of toolCalls ?? []) {
      const fn = tc.function as Record<string, unknown> | undefined;
      if (!fn) continue;
      const toolCall: ToolCall = {
        id: String(tc.id ?? ''),
        type: 'function',
        function: { name: String(fn.name ?? ''), arguments: String(fn.arguments ?? '') },
      };
      results.push({ type: 'tool-call', toolCall, index });
    }

    const finishReason = choice.finish_reason as string | undefined;
    results.push({
      type: 'finish',
      finishReason: finishReason ? mapFinishReason(finishReason) : 'stop',
      usage: mapUsage(payload.usage),
      index,
    });
  }

  return results;
}
