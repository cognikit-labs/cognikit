/**
 * Anthropic Messages API stream adapter.
 *
 * Anthropic uses named SSE events (`event: message_start`, etc.) with
 * JSON payloads in the `data` field. This adapter maps those events
 * into CogniKit's StreamChunk discriminated union.
 */

import type { CompletionUsage, FinishChunk, StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';

function mapStopReason(raw: string): FinishChunk['finishReason'] {
  switch (raw) {
    case 'end_turn':
      return 'stop';
    case 'max_tokens':
      return 'length';
    case 'stop_sequence':
      return 'stop';
    case 'tool_use':
      return 'tool-calls';
    default:
      return 'stop';
  }
}

function mapUsage(raw: unknown): CompletionUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, number>;
  return {
    promptTokens: u.input_tokens ?? 0,
    completionTokens: u.output_tokens ?? 0,
    totalTokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0),
  };
}

export function decodeAnthropicChunk(event: SSEEvent): StreamChunk | null {
  // Detect Anthropic format by SSE event type or data type
  const sseEventType = event.event || '';

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return null; // not JSON, let next adapter try
  }

  const dataType = payload.type as string | undefined;

  // Detect Anthropic by SSE event type only (not data type, which overlaps
  // with CogniKit's protocol). Anthropic always uses named SSE events.
  if (
    !sseEventType.startsWith('message_') &&
    !sseEventType.startsWith('content_block_') &&
    sseEventType !== 'ping' &&
    sseEventType !== 'error'
  ) {
    return null;
  }

  // ---- Handle by event type (most reliable) ----

  switch (sseEventType || dataType) {
    case 'message_start': {
      const msg = payload.message as Record<string, unknown> | undefined;
      return {
        type: 'metadata',
        metadata: {
          provider: 'anthropic',
          messageId: msg?.id,
          model: msg?.model,
          usage: mapUsage(msg?.usage),
        },
      };
    }

    case 'content_block_start': {
      const block = payload.content_block as Record<string, unknown> | undefined;
      if (!block) return null;

      if (block.type === 'text') {
        return { type: 'metadata', metadata: { contentType: 'text', index: payload.index } };
      }

      if (block.type === 'tool_use') {
        return {
          type: 'tool-call',
          toolCall: {
            id: String(block.id ?? ''),
            type: 'function',
            function: {
              name: String(block.name ?? ''),
              arguments: JSON.stringify(block.input ?? {}),
            },
          },
        };
      }

      return null;
    }

    case 'content_block_delta': {
      const delta = payload.delta as Record<string, unknown> | undefined;
      if (!delta) return null;

      if (delta.type === 'text_delta') {
        return { type: 'text-delta', textDelta: String(delta.text ?? '') };
      }

      if (delta.type === 'input_json_delta') {
        return {
          type: 'tool-call-delta',
          toolCallId: String(payload.index ?? ''),
          delta: String(delta.partial_json ?? ''),
        };
      }

      return null;
    }

    case 'content_block_stop':
      return null;

    case 'message_delta': {
      const delta = payload.delta as Record<string, unknown> | undefined;
      const stopReason = String(delta?.stop_reason ?? 'end_turn');
      return {
        type: 'finish',
        finishReason: mapStopReason(stopReason),
        usage: mapUsage(payload.usage),
      };
    }

    case 'message_stop':
      return null;

    case 'ping':
      return null;

    case 'error':
      return {
        type: 'error',
        error: String((payload.error as Record<string, unknown>)?.message ?? 'Anthropic API error'),
        code: 'API_ERROR',
      };

    default:
      return null;
  }
}
