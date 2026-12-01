/** Anthropic Messages non-streaming response → stream chunks. */

import type { StreamChunk } from '../../../types.js';
import { mapStopReason, mapUsage } from '../anthropic.js';

export function decodeAnthropicResponse(payload: Record<string, unknown>): StreamChunk[] | null {
  const content = payload.content as Array<Record<string, unknown>> | undefined;
  if (payload.type !== 'message' || !Array.isArray(content)) return null;

  const results: StreamChunk[] = [];

  for (const block of content) {
    if (block.type === 'text') {
      results.push({ type: 'text-delta', textDelta: String(block.text ?? '') });
    } else if (block.type === 'thinking') {
      results.push({
        type: 'reasoning-delta',
        textDelta: String(block.thinking ?? ''),
        signature: block.signature ? String(block.signature) : undefined,
      });
    } else if (block.type === 'tool_use') {
      results.push({
        type: 'tool-call',
        toolCall: {
          id: String(block.id ?? ''),
          type: 'function',
          function: {
            name: String(block.name ?? ''),
            arguments: JSON.stringify(block.input ?? {}),
          },
        },
      });
    }
  }

  results.push({
    type: 'finish',
    finishReason: mapStopReason(String(payload.stop_reason ?? 'end_turn')),
    usage: mapUsage(payload.usage),
  });

  return results;
}
