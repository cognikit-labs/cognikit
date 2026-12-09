/**
 * The CogniKit wire protocol, response side: what a backend sends back.
 * See docs/protocol.md for the full specification.
 *
 * - Streaming: each SSE event's `data` is one `StreamChunk` as JSON.
 * - Non-streaming: one JSON body `{ message, finishReason?, usage? }`.
 *
 * Decoding is strict about required fields and lenient about everything
 * else: a malformed chunk becomes an `error` chunk (`INVALID_CHUNK`), an
 * unknown chunk type is skipped (so backends can add types safely), and a
 * `data: [DONE]` line is ignored.
 */

import type { CompletionUsage, FinishChunk, StreamChunk, ToolCall, ToolResult } from '../types.js';
import type { SSEEvent } from './sse-parser.js';

type Json = Record<string, unknown>;

const FINISH_REASONS: ReadonlySet<string> = new Set<FinishChunk['finishReason']>([
  'stop',
  'length',
  'tool-calls',
  'error',
  'content-filter',
]);

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';

function invalid(reason: string, data: string): StreamChunk {
  return {
    type: 'error',
    error: `Invalid chunk from backend: ${reason} — ${data.slice(0, 100)}`,
    code: 'INVALID_CHUNK',
  };
}

function index(payload: Json): { index?: number } {
  return typeof payload.index === 'number' ? { index: payload.index } : {};
}

function usage(value: unknown): CompletionUsage | undefined {
  if (!isObject(value)) return undefined;
  const n = (k: string) => (typeof value[k] === 'number' ? (value[k] as number) : 0);
  const promptTokens = n('promptTokens');
  const completionTokens = n('completionTokens');
  const totalTokens =
    typeof value.totalTokens === 'number' ? value.totalTokens : promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

function finishReason(value: unknown): FinishChunk['finishReason'] {
  return isString(value) && FINISH_REASONS.has(value)
    ? (value as FinishChunk['finishReason'])
    : 'stop';
}

/** Validate a tool call object; returns `null` if a required field is missing. */
export function decodeToolCall(value: unknown): ToolCall | null {
  if (!isObject(value) || !isString(value.id) || !isObject(value.function)) return null;
  const fn = value.function;
  if (!isString(fn.name)) return null;
  return {
    id: value.id,
    type: 'function',
    function: { name: fn.name, arguments: isString(fn.arguments) ? fn.arguments : '' },
  };
}

/** Decode one parsed JSON chunk. Exported for the non-streaming path and tests. */
export function decodeChunkPayload(payload: Json, raw: string): StreamChunk[] {
  if (!isString(payload.type)) {
    return [invalid('missing "type"', raw)];
  }

  switch (payload.type) {
    case 'text-delta':
      if (!isString(payload.textDelta)) return [invalid('text-delta needs "textDelta"', raw)];
      return [{ type: 'text-delta', textDelta: payload.textDelta, ...index(payload) }];

    case 'reasoning-delta':
      if (!isString(payload.textDelta)) return [invalid('reasoning-delta needs "textDelta"', raw)];
      return [
        {
          type: 'reasoning-delta',
          textDelta: payload.textDelta,
          ...(isString(payload.signature) ? { signature: payload.signature } : {}),
          ...index(payload),
        },
      ];

    case 'tool-call': {
      const call = decodeToolCall(payload.toolCall);
      if (!call)
        return [invalid('tool-call needs "toolCall.id" and "toolCall.function.name"', raw)];
      return [{ type: 'tool-call', toolCall: call, ...index(payload) }];
    }

    case 'tool-call-delta':
      if (!isString(payload.toolCallId) || !isString(payload.delta)) {
        return [invalid('tool-call-delta needs "toolCallId" and "delta"', raw)];
      }
      return [
        {
          type: 'tool-call-delta',
          toolCallId: payload.toolCallId,
          delta: payload.delta,
          ...index(payload),
        },
      ];

    case 'tool-result': {
      const result = payload.toolResult;
      if (!isObject(result) || !isString(result.toolCallId)) {
        return [invalid('tool-result needs "toolResult.toolCallId"', raw)];
      }
      return [
        {
          type: 'tool-result',
          toolResult: {
            toolCallId: result.toolCallId,
            toolName: isString(result.toolName) ? result.toolName : '',
            result: result.result,
          } satisfies ToolResult,
        },
      ];
    }

    case 'error':
      return [
        {
          type: 'error',
          error: isString(payload.error) ? payload.error : 'Unknown error',
          ...(isString(payload.code) ? { code: payload.code } : {}),
        },
      ];

    case 'finish': {
      const u = usage(payload.usage);
      return [
        {
          type: 'finish',
          finishReason: finishReason(payload.finishReason),
          ...(u ? { usage: u } : {}),
          ...index(payload),
        },
      ];
    }

    case 'metadata':
      return [{ type: 'metadata', metadata: isObject(payload.metadata) ? payload.metadata : {} }];

    default:
      // A chunk type this version doesn't know: skip it.
      return [];
  }
}

/** Decode one SSE event into chunks. Never throws. */
export function decodeChunk(event: SSEEvent): StreamChunk[] {
  const data = event.data.trim();
  if (data === '' || data === '[DONE]') return [];

  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return [
      {
        type: 'error',
        error: `Invalid JSON from backend: ${data.slice(0, 100)}`,
        code: 'PARSE_ERROR',
      },
    ];
  }
  if (!isObject(payload)) return [invalid('expected a JSON object', data)];
  return decodeChunkPayload(payload, data);
}

/**
 * Decode a non-streaming (`stream: false`) response body into the same
 * chunks a stream would have produced. Never throws.
 */
export function decodeResponse(body: unknown): StreamChunk[] {
  const raw = JSON.stringify(body) ?? '';
  if (!isObject(body) || !isObject(body.message)) {
    return [invalid('a non-streaming response needs a "message" object', raw)];
  }
  const { message } = body;
  const chunks: StreamChunk[] = [];

  for (const block of Array.isArray(message.reasoning) ? message.reasoning : []) {
    if (isObject(block) && isString(block.text)) {
      chunks.push({
        type: 'reasoning-delta',
        textDelta: block.text,
        ...(isString(block.signature) ? { signature: block.signature } : {}),
      });
    }
  }
  if (isString(message.content) && message.content) {
    chunks.push({ type: 'text-delta', textDelta: message.content });
  }
  for (const value of Array.isArray(message.toolCalls) ? message.toolCalls : []) {
    const call = decodeToolCall(value);
    chunks.push(call ? { type: 'tool-call', toolCall: call } : invalid('bad tool call', raw));
  }

  const u = usage(body.usage);
  chunks.push({
    type: 'finish',
    finishReason: finishReason(body.finishReason),
    ...(u ? { usage: u } : {}),
  });
  return chunks;
}
