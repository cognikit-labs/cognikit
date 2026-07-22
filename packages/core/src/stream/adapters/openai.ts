/**
 * OpenAI-compatible stream adapter.
 *
 * Decodes OpenAI Chat Completions API stream chunks into CogniKit's
 * StreamChunk discriminated union. Also works with any API that uses
 * the same format (OpenCode, Groq, Together, vLLM, etc.).
 */

import type { CompletionUsage, FinishChunk, StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';

function mapFinishReason(raw: string): FinishChunk['finishReason'] {
  switch (raw) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'tool_calls':
      return 'tool-calls';
    case 'content_filter':
      return 'content-filter';
    default:
      return 'stop';
  }
}

function mapUsage(raw: unknown): CompletionUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, number>;
  if (u.prompt_tokens === undefined && u.total_tokens === undefined) return undefined;
  return {
    promptTokens: u.prompt_tokens ?? 0,
    completionTokens: u.completion_tokens ?? 0,
    totalTokens: u.total_tokens ?? 0,
  };
}

export function decodeOpenAIChunk(event: SSEEvent): StreamChunk | null {
  // [DONE] sentinel
  if (event.data.trim() === '[DONE]') {
    return { type: 'finish', finishReason: 'stop' };
  }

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

  // Top-level API error — detect before format check since OpenAI
  // error responses don't include object/choices fields.
  // Only match if error is an object (CogniKit format uses string error messages).
  if (typeof payload.error === 'object' && payload.error !== null) {
    const err = payload.error as Record<string, unknown>;
    return {
      type: 'error',
      error: String(err.message ?? err.code ?? 'OpenAI API error'),
      code: 'API_ERROR',
    };
  }

  // Detect format by known fields — return null to let next adapter try
  const isOpenAI = payload.object === 'chat.completion.chunk' || Array.isArray(payload.choices);
  if (!isOpenAI) return null;

  // OpenCode-specific metadata (cost, usage) — emitted before choices processing
  if (payload['x-opencode-type']) {
    return {
      type: 'metadata',
      metadata: {
        provider: 'opencode',
        opencodeType: payload['x-opencode-type'],
        cost: payload.cost,
        usage: payload.normalizedUsage
          ? {
              promptTokens: (payload.normalizedUsage as Record<string, number>).inputTokens,
              completionTokens: (payload.normalizedUsage as Record<string, number>).outputTokens,
              totalTokens:
                (payload.normalizedUsage as Record<string, number>).inputTokens +
                (payload.normalizedUsage as Record<string, number>).outputTokens,
            }
          : undefined,
      },
    };
  }

  const choices = payload.choices as Array<Record<string, unknown>> | undefined;
  if (!choices?.length) {
    const { object: _obj, choices: _ch, ...rest } = payload;
    return { type: 'metadata', metadata: rest };
  }
  const choice = choices[0];

  const delta = choice.delta as Record<string, unknown> | undefined;

  // Text delta
  const content = delta?.content as string | undefined;
  if (content) {
    return { type: 'text-delta', textDelta: content };
  }

  // Reasoning content (DeepSeek R1, OpenCode, etc.)
  const reasoning = delta?.reasoning_content as string | undefined;
  if (reasoning) {
    return { type: 'metadata', metadata: { type: 'reasoning', text: reasoning } };
  }

  // Role announcement (e.g. initial chunk with delta.role="assistant")
  if (delta?.role) {
    return { type: 'metadata', metadata: { role: delta.role } };
  }

  // Tool calls
  const toolCalls = delta?.tool_calls as Array<Record<string, unknown>> | undefined;
  if (toolCalls?.[0]) {
    const tc = toolCalls[0];
    const fn = tc.function as Record<string, unknown> | undefined;

    // Tool call start (has name)
    if (fn?.name) {
      return {
        type: 'tool-call',
        toolCall: {
          id: String(tc.id ?? tc.index ?? ''),
          type: 'function',
          function: {
            name: String(fn.name),
            arguments: String(fn.arguments ?? ''),
          },
        },
      };
    }

    // Tool call argument delta
    if (fn?.arguments) {
      return {
        type: 'tool-call-delta',
        toolCallId: String(tc.id ?? ''),
        delta: String(fn.arguments),
      };
    }
  }

  // Refusal
  if (delta?.refusal) {
    return {
      type: 'error',
      error: String(delta.refusal),
      code: 'CONTENT_REFUSAL',
    };
  }

  // Finish reason
  const finishReason = choice.finish_reason as string | undefined;
  if (finishReason) {
    return {
      type: 'finish',
      finishReason: mapFinishReason(finishReason),
      usage: mapUsage(payload.usage),
    };
  }

  // Empty chunk (role announcement, keepalive) — skip
  return null;
}
