import { describe, expect, it } from 'vitest';
import { decodeOpenAIChunk } from '../../stream/adapters/openai.js';
import type {
  ErrorChunk,
  FinishChunk,
  MetadataChunk,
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
    expect((result as TextDeltaChunk).type).toBe('text-delta');
    expect((result as TextDeltaChunk).textDelta).toBe('Hello');
  });

  it('decodes finish with stop reason and usage', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-4o","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}',
      ),
    );
    expect(result).not.toBeNull();
    const finish = result as FinishChunk;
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
    expect((result as FinishChunk).finishReason).toBe('length');
  });

  it('maps finish_reason tool_calls correctly', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}',
      ),
    );
    expect((result as FinishChunk).finishReason).toBe('tool-calls');
  });

  it('maps finish_reason content_filter correctly', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"content_filter"}]}',
      ),
    );
    expect((result as FinishChunk).finishReason).toBe('content-filter');
  });

  it('decodes [DONE] sentinel as finish', () => {
    const result = decodeOpenAIChunk(event('[DONE]'));
    expect(result).not.toBeNull();
    const finish = result as FinishChunk;
    expect(finish.type).toBe('finish');
    expect(finish.finishReason).toBe('stop');
  });

  it('decodes top-level API error', () => {
    const result = decodeOpenAIChunk(
      event('{"error":{"message":"Rate limit exceeded","type":"rate_limit","code":"rate_limit"}}'),
    );
    expect(result).not.toBeNull();
    const err = result as ErrorChunk;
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
    expect(result).not.toBeNull();
    const tc = result as ToolCallChunk;
    expect(tc.type).toBe('tool-call');
    expect(tc.toolCall.id).toBe('call_1');
    expect(tc.toolCall.function.name).toBe('get_weather');
  });

  it('decodes tool-call-delta for incremental arguments', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"arguments":"{\\"ci"}}]}}]}',
      ),
    );
    expect(result).not.toBeNull();
    const tcd = result as ToolCallDeltaChunk;
    expect(tcd.type).toBe('tool-call-delta');
    expect(tcd.toolCallId).toBe('call_1');
    expect(tcd.delta).toBe('{"ci');
  });

  it('returns null for empty delta chunks', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":null}]}',
      ),
    );
    expect(result).toBeNull();
  });

  it('returns null for non-OpenAI format', () => {
    const result = decodeOpenAIChunk(event('{"type":"text-delta","textDelta":"Hello"}'));
    expect(result).toBeNull();
  });

  it('returns null for empty content string', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":""},"finish_reason":null}]}',
      ),
    );
    expect(result).toBeNull();
  });

  it('decodes reasoning_content as metadata chunk', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","created":1,"model":"deepseek","choices":[{"index":0,"delta":{"reasoning_content":"Let me think..."},"finish_reason":null}]}',
      ),
    );
    expect(result).not.toBeNull();
    expect((result as MetadataChunk).type).toBe('metadata');
    expect((result as MetadataChunk).metadata.type).toBe('reasoning');
    expect((result as MetadataChunk).metadata.text).toBe('Let me think...');
  });

  it('decodes OpenCode inference-cost as metadata', () => {
    const result = decodeOpenAIChunk(
      event(
        '{"choices":[],"x-opencode-type":"inference-cost","cost":"0.00000000","normalizedUsage":{"inputTokens":10,"outputTokens":5,"reasoningTokens":0,"cacheReadTokens":0,"cacheWrite5mTokens":0,"cacheWrite1hTokens":0}}',
      ),
    );
    expect(result).not.toBeNull();
    const meta = result as MetadataChunk;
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

  it('decodes reasoning as metadata, content as text-delta', () => {
    const reasoning = decodeOpenAIChunk(
      event(
        '{"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"reasoning_content":"Thinking..."},"finish_reason":null}]}',
      ),
    );
    expect((reasoning as MetadataChunk).type).toBe('metadata');
    expect((reasoning as MetadataChunk).metadata.text).toBe('Thinking...');

    const content = decodeOpenAIChunk(
      event(
        '{"id":"2","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"Hello!"},"finish_reason":null}]}',
      ),
    );
    expect((content as TextDeltaChunk).type).toBe('text-delta');
    expect((content as TextDeltaChunk).textDelta).toBe('Hello!');
  });

  it('decodes empty choices as metadata', () => {
    const result = decodeOpenAIChunk(event('{"choices":[],"cost":"0"}'));
    expect(result).not.toBeNull();
    const meta = result as MetadataChunk;
    expect(meta.type).toBe('metadata');
    expect(meta.metadata.cost).toBe('0');
  });
});
