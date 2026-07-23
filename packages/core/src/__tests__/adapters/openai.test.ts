import { describe, expect, it } from 'vitest';
import { decodeOpenAIChunk } from '../../stream/adapters/openai.js';
import type {
  ErrorChunk,
  FinishChunk,
  MetadataChunk,
  ReasoningDeltaChunk,
  TextDeltaChunk,
  ToolCallChunk,
  ToolCallDeltaChunk,
} from '../../types.js';

function event(data: string) {
  return { event: '', data };
}

describe('decodeOpenAIChunk', () => {
  it('decodes text-delta from delta.content', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-4o","choices":[{"index":0,"delta":{"content":"Hello"},"finish_reason":null}]}',
      ),
    );
    expect(result).not.toBeNull();
    expect(result).toHaveLength(1);
    expect((result?.[0] as TextDeltaChunk).type).toBe('text-delta');
    expect((result?.[0] as TextDeltaChunk).textDelta).toBe('Hello');
    expect((result?.[0] as TextDeltaChunk).index).toBe(0);
  });

  it('decodes finish with stop reason and usage', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-4o","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}',
      ),
    );
    expect(result).toHaveLength(1);
    const finish = result?.[0] as FinishChunk;
    expect(finish.type).toBe('finish');
    expect(finish.finishReason).toBe('stop');
    expect(finish.usage).toEqual({
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
    });
  });

  it('maps finish_reason length correctly', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"length"}]}',
      ),
    );
    expect((result?.[0] as FinishChunk).finishReason).toBe('length');
  });

  it('maps finish_reason tool_calls correctly', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}',
      ),
    );
    expect((result?.[0] as FinishChunk).finishReason).toBe('tool-calls');
  });

  it('maps finish_reason content_filter correctly', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"content_filter"}]}',
      ),
    );
    expect((result?.[0] as FinishChunk).finishReason).toBe('content-filter');
  });

  it('decodes [DONE] sentinel as finish', () => {
    const result = decodeOpenAIChunk(event('[DONE]'));
    expect(result).toHaveLength(1);
    const finish = result?.[0] as FinishChunk;
    expect(finish.type).toBe('finish');
    expect(finish.finishReason).toBe('stop');
  });

  it('decodes top-level API error', () => {
    const result = decodeOpenAIChunk(
      event('{"error":{"message":"Rate limit exceeded","type":"rate_limit","code":"rate_limit"}}'),
    );
    expect(result).toHaveLength(1);
    const err = result?.[0] as ErrorChunk;
    expect(err.type).toBe('error');
    expect(err.error).toBe('Rate limit exceeded');
    expect(err.code).toBe('API_ERROR');
  });

  it('decodes tool-call with name and arguments', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":\\"London\\"}"}}]}}]}',
      ),
    );
    expect(result).toHaveLength(1);
    const tc = result?.[0] as ToolCallChunk;
    expect(tc.type).toBe('tool-call');
    expect(tc.toolCall.id).toBe('call_1');
    expect(tc.toolCall.function.name).toBe('get_weather');
    expect(tc.providerIndex).toBe('0');
  });

  it('decodes tool-call-delta for incremental arguments', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"arguments":"{\\"ci"}}]}}]}',
      ),
    );
    expect(result).toHaveLength(1);
    const tcd = result?.[0] as ToolCallDeltaChunk;
    expect(tcd.type).toBe('tool-call-delta');
    expect(tcd.toolCallId).toBe('call_1');
    expect(tcd.delta).toBe('{"ci');
    expect(tcd.providerIndex).toBe('0');
  });

  it('decodes parallel tool calls in a single event (regression)', () => {
    // Regression test: previously only `delta.tool_calls[0]` was read,
    // silently dropping any concurrent tool call beyond the first.
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"tool_calls":[' +
          '{"index":0,"id":"call_1","type":"function","function":{"name":"get_weather","arguments":""}},' +
          '{"index":1,"id":"call_2","type":"function","function":{"name":"get_time","arguments":""}}' +
          ']}}]}',
      ),
    );
    expect(result).toHaveLength(2);
    const [first, second] = result as ToolCallChunk[];
    expect(first.toolCall.id).toBe('call_1');
    expect(first.toolCall.function.name).toBe('get_weather');
    expect(first.providerIndex).toBe('0');
    expect(second.toolCall.id).toBe('call_2');
    expect(second.toolCall.function.name).toBe('get_time');
    expect(second.providerIndex).toBe('1');
  });

  it('decodes multiple choices (n > 1) in a single event (regression)', () => {
    // Regression test: previously only `choices[0]` was ever read.
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[' +
          '{"index":0,"delta":{"content":"Hello from choice 0"},"finish_reason":null},' +
          '{"index":1,"delta":{"content":"Hello from choice 1"},"finish_reason":null}' +
          ']}',
      ),
    );
    expect(result).toHaveLength(2);
    const [first, second] = result as TextDeltaChunk[];
    expect(first.textDelta).toBe('Hello from choice 0');
    expect(first.index).toBe(0);
    expect(second.textDelta).toBe('Hello from choice 1');
    expect(second.index).toBe(1);
  });

  it('returns [] for empty delta chunks (recognized format, nothing to emit)', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":null}]}',
      ),
    );
    expect(result).toEqual([]);
  });

  it('returns null for non-OpenAI format', () => {
    const result = decodeOpenAIChunk(event('{"type":"text-delta","textDelta":"Hello"}'));
    expect(result).toBeNull();
  });

  it('returns [] for empty content string', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":""},"finish_reason":null}]}',
      ),
    );
    expect(result).toEqual([]);
  });

  it('decodes reasoning_content as a reasoning-delta chunk', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","created":1,"model":"deepseek","choices":[{"index":0,"delta":{"reasoning_content":"Let me think..."},"finish_reason":null}]}',
      ),
    );
    expect(result).toHaveLength(1);
    const reasoning = result?.[0] as ReasoningDeltaChunk;
    expect(reasoning.type).toBe('reasoning-delta');
    expect(reasoning.textDelta).toBe('Let me think...');
    expect(reasoning.index).toBe(0);
  });

  it('decodes OpenCode inference-cost as metadata', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"choices":[],"x-opencode-type":"inference-cost","cost":"0.00000000","normalizedUsage":{"inputTokens":10,"outputTokens":5,"reasoningTokens":0,"cacheReadTokens":0,"cacheWrite5mTokens":0,"cacheWrite1hTokens":0}}',
      ),
    );
    expect(result).toHaveLength(1);
    const meta = result?.[0] as MetadataChunk;
    expect(meta.type).toBe('metadata');
    expect(meta.metadata.provider).toBe('opencode');
    expect(meta.metadata.opencodeType).toBe('inference-cost');
    expect(meta.metadata.cost).toBe('0.00000000');
    expect(meta.metadata.usage).toEqual({
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
    });
  });

  it('decodes reasoning as reasoning-delta, content as text-delta', () => {
    const reasoning = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"reasoning_content":"Thinking..."},"finish_reason":null}]}',
      ),
    );
    expect((reasoning?.[0] as ReasoningDeltaChunk).type).toBe('reasoning-delta');
    expect((reasoning?.[0] as ReasoningDeltaChunk).textDelta).toBe('Thinking...');

    const content = decodeOpenAIChunk(
      event(
        '{"id":"2","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"Hello!"},"finish_reason":null}]}',
      ),
    );
    expect((content?.[0] as TextDeltaChunk).type).toBe('text-delta');
    expect((content?.[0] as TextDeltaChunk).textDelta).toBe('Hello!');
  });

  it('decodes empty choices as metadata', () => {
    const result = decodeOpenAIChunk(event('{"choices":[],"cost":"0"}'));
    expect(result).toHaveLength(1);
    const meta = result?.[0] as MetadataChunk;
    expect(meta.type).toBe('metadata');
    expect(meta.metadata.cost).toBe('0');
  });
});
