/**
 * CogniKit native protocol adapter.
 *
 * Decodes SSE events that follow CogniKit's own streaming protocol
 * (the `type`-based discriminated union).
 */

import type {
  CompletionUsage,
  FinishChunk,
  StreamChunk,
  ToolCall,
  ToolResult,
} from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';

export function decodeCogniKitChunk(event: SSEEvent): StreamChunk[] | null {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return [
      {
        type: 'error',
        error: `Invalid JSON in SSE data: ${event.data.slice(0, 100)}`,
        code: 'PARSE_ERROR',
      },
    ];
  }

  const { type, ...rest } = payload as { type?: unknown } & Record<string, unknown>;

  if (typeof type !== 'string') return null;

  switch (type) {
    case 'text-delta':
      return [
        {
          type: 'text-delta',
          textDelta: String(rest.textDelta ?? ''),
        },
      ];

    case 'tool-call-delta':
      return [
        {
          type: 'tool-call-delta',
          toolCallId: String(rest.toolCallId ?? ''),
          delta: String(rest.delta ?? ''),
        },
      ];

    case 'tool-call':
      return [
        {
          type: 'tool-call',
          toolCall: rest.toolCall as ToolCall,
        },
      ];

    case 'tool-result':
      return [
        {
          type: 'tool-result',
          toolResult: rest.toolResult as ToolResult,
        },
      ];

    case 'error':
      return [
        {
          type: 'error',
          error: String(rest.error ?? 'Unknown error'),
          code: rest.code ? String(rest.code) : undefined,
        },
      ];

    case 'finish':
      return [
        {
          type: 'finish',
          finishReason: (rest.finishReason as FinishChunk['finishReason']) ?? 'stop',
          usage: rest.usage as CompletionUsage | undefined,
        },
      ];

    case 'metadata':
      return [
        {
          type: 'metadata',
          metadata: (rest.metadata ?? rest) as Record<string, unknown>,
        },
      ];

    case 'reasoning-delta':
      return [
        {
          type: 'reasoning-delta',
          textDelta: String(rest.textDelta ?? ''),
          signature: rest.signature ? String(rest.signature) : undefined,
        },
      ];

    default:
      // Recognized as CogniKit's protocol (has a string `type`), just an
      // event type this build doesn't know about yet — forward-compatible
      // no-op rather than an error or a reparse-as-something-else attempt.
      return [];
  }
}
