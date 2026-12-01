/** Anthropic Messages stream → chunks. Anthropic names every event (`event: message_start`, …). */

import type { CompletionUsage, FinishChunk, StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';

export function mapStopReason(raw: string): FinishChunk['finishReason'] {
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

export function mapUsage(raw: unknown): CompletionUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, number>;
  return {
    promptTokens: u.input_tokens ?? 0,
    completionTokens: u.output_tokens ?? 0,
    totalTokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0),
  };
}

export function decodeAnthropicChunk(event: SSEEvent): StreamChunk[] | null {
  const sseEventType = event.event || '';

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return null; // not JSON, let next adapter try
  }

  const dataType = payload.type as string | undefined;

  // Detect by the SSE event name: the payload's `type` overlaps with CogniKit's format.
  if (
    !sseEventType.startsWith('message_') &&
    !sseEventType.startsWith('content_block_') &&
    sseEventType !== 'ping' &&
    sseEventType !== 'error'
  ) {
    return null;
  }

  // From here the event is Anthropic's, so never return `null`.

  switch (sseEventType || dataType) {
    case 'message_start': {
      const msg = payload.message as Record<string, unknown> | undefined;
      return [
        {
          type: 'metadata',
          metadata: {
            provider: 'anthropic',
            messageId: msg?.id,
            model: msg?.model,
            usage: mapUsage(msg?.usage),
          },
        },
      ];
    }

    case 'content_block_start': {
      const block = payload.content_block as Record<string, unknown> | undefined;
      if (!block) return [];

      if (block.type === 'text') {
        return [{ type: 'metadata', metadata: { contentType: 'text', index: payload.index } }];
      }

      if (block.type === 'thinking') {
        return [{ type: 'metadata', metadata: { contentType: 'thinking', index: payload.index } }];
      }

      if (block.type === 'tool_use') {
        // Streams send `input: {}` here and the real arguments as deltas;
        // starting from "{}" would make the joined arguments invalid JSON.
        const input = block.input;
        const hasInput =
          input !== undefined &&
          input !== null &&
          !(typeof input === 'object' && Object.keys(input).length === 0);
        return [
          {
            type: 'tool-call',
            toolCall: {
              id: String(block.id ?? ''),
              type: 'function',
              function: {
                name: String(block.name ?? ''),
                arguments: hasInput ? JSON.stringify(input) : '',
              },
            },
            providerIndex: payload.index !== undefined ? String(payload.index) : undefined,
          },
        ];
      }

      // A block type we don't map.
      return [];
    }

    case 'content_block_delta': {
      const delta = payload.delta as Record<string, unknown> | undefined;
      if (!delta) return [];

      if (delta.type === 'text_delta') {
        return [{ type: 'text-delta', textDelta: String(delta.text ?? '') }];
      }

      if (delta.type === 'input_json_delta') {
        return [
          {
            type: 'tool-call-delta',
            toolCallId: String(payload.index ?? ''),
            delta: String(delta.partial_json ?? ''),
            providerIndex: payload.index !== undefined ? String(payload.index) : undefined,
          },
        ];
      }

      if (delta.type === 'thinking_delta') {
        return [{ type: 'reasoning-delta', textDelta: String(delta.thinking ?? '') }];
      }

      if (delta.type === 'signature_delta') {
        return [
          { type: 'reasoning-delta', textDelta: '', signature: String(delta.signature ?? '') },
        ];
      }

      return [];
    }

    case 'content_block_stop':
      return [];

    case 'message_delta': {
      const delta = payload.delta as Record<string, unknown> | undefined;
      const stopReason = String(delta?.stop_reason ?? 'end_turn');
      return [
        {
          type: 'finish',
          finishReason: mapStopReason(stopReason),
          usage: mapUsage(payload.usage),
        },
      ];
    }

    case 'message_stop':
      return [];

    case 'ping':
      return [];

    case 'error':
      return [
        {
          type: 'error',
          error: String(
            (payload.error as Record<string, unknown>)?.message ?? 'Anthropic API error',
          ),
          code: 'API_ERROR',
        },
      ];

    default:
      return [];
  }
}
