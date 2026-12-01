/**
 * OpenAI-compatible stream adapter.
 *
 * Decodes OpenAI Chat Completions API stream chunks into CogniKit's
 * StreamChunk discriminated union. Also works with any API that uses
 * the same format (OpenCode, Groq, Together, vLLM, etc.).
 *
 * A single SSE event can carry more than one choice (the `n` parameter)
 * and more than one concurrent tool call (parallel function calling) — this
 * adapter loops both and can return multiple StreamChunks per event.
 */

import type { CompletionUsage, FinishChunk, StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';

export function mapFinishReason(raw: string): FinishChunk['finishReason'] {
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

export function mapUsage(raw: unknown): CompletionUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, number>;
  if (u.prompt_tokens === undefined && u.total_tokens === undefined) return undefined;
  return {
    promptTokens: u.prompt_tokens ?? 0,
    completionTokens: u.completion_tokens ?? 0,
    totalTokens: u.total_tokens ?? 0,
  };
}

/** Decode a single choice's delta into zero or more StreamChunks. */
function decodeChoice(choice: Record<string, unknown>, usage: unknown): StreamChunk[] {
  const results: StreamChunk[] = [];
  const index = typeof choice.index === 'number' ? choice.index : undefined;
  const delta = choice.delta as Record<string, unknown> | undefined;

  const content = delta?.content as string | undefined;
  if (content) {
    results.push({ type: 'text-delta', textDelta: content, index });
  }

  const reasoning = delta?.reasoning_content as string | undefined;
  if (reasoning) {
    results.push({ type: 'reasoning-delta', textDelta: reasoning, index });
  }

  if (delta?.role) {
    results.push({ type: 'metadata', metadata: { role: delta.role, index } });
  }

  const toolCalls = delta?.tool_calls as Array<Record<string, unknown>> | undefined;
  for (const tc of toolCalls ?? []) {
    const fn = tc.function as Record<string, unknown> | undefined;
    const providerIndex = tc.index !== undefined ? String(tc.index) : undefined;

    if (fn?.name) {
      results.push({
        type: 'tool-call',
        toolCall: {
          id: String(tc.id ?? tc.index ?? ''),
          type: 'function',
          function: {
            name: String(fn.name),
            arguments: String(fn.arguments ?? ''),
          },
        },
        providerIndex,
        index,
      });
    } else if (fn?.arguments) {
      results.push({
        type: 'tool-call-delta',
        toolCallId: String(tc.id ?? ''),
        delta: String(fn.arguments),
        providerIndex,
        index,
      });
    }
  }

  if (delta?.refusal) {
    results.push({ type: 'error', error: String(delta.refusal), code: 'CONTENT_REFUSAL' });
  }

  const finishReason = choice.finish_reason as string | undefined;
  if (finishReason) {
    results.push({
      type: 'finish',
      finishReason: mapFinishReason(finishReason),
      usage: mapUsage(usage),
      index,
    });
  }

  return results;
}

export function decodeOpenAIChunk(event: SSEEvent): StreamChunk[] | null {
  // [DONE] sentinel
  if (event.data.trim() === '[DONE]') {
    return [{ type: 'finish', finishReason: 'stop' }];
  }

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

  // Top-level API error — detect before format check since OpenAI
  // error responses don't include object/choices fields.
  // Only match if error is an object (CogniKit format uses string error messages).
  if (typeof payload.error === 'object' && payload.error !== null) {
    const err = payload.error as Record<string, unknown>;
    return [
      {
        type: 'error',
        error: String(err.message ?? err.code ?? 'OpenAI API error'),
        code: 'API_ERROR',
      },
    ];
  }

  // Detect format by known fields — return null to let next adapter try
  const isOpenAI = payload.object === 'chat.completion.chunk' || Array.isArray(payload.choices);
  if (!isOpenAI) return null;

  // OpenCode-specific metadata (cost, usage) — emitted before choices processing
  if (payload['x-opencode-type']) {
    return [
      {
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
      },
    ];
  }

  const choices = payload.choices as Array<Record<string, unknown>> | undefined;
  if (!choices?.length) {
    const { object: _obj, choices: _ch, ...rest } = payload;
    // `stream_options: { include_usage: true }` sends usage in a final event
    // with an empty `choices` array, after the finish chunk. Tag it with
    // `event: 'usage'` (the same convention the Gemini adapter uses) so
    // runChat()/chatMachine can pick it up.
    const usage = mapUsage(payload.usage);
    if (usage) {
      return [{ type: 'metadata', metadata: { ...rest, event: 'usage', usage } }];
    }
    return [{ type: 'metadata', metadata: rest }];
  }

  const results: StreamChunk[] = [];
  for (const choice of choices) {
    results.push(...decodeChoice(choice, payload.usage));
  }
  return results;
}
