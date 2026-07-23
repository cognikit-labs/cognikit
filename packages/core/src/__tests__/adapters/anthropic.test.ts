import { describe, expect, it } from 'vitest';
import { decodeAnthropicChunk } from '../../stream/adapters/anthropic.js';
import type {
  ErrorChunk,
  FinishChunk,
  MetadataChunk,
  ReasoningDeltaChunk,
  TextDeltaChunk,
  ToolCallChunk,
  ToolCallDeltaChunk,
} from '../../types.js';

function event(eventType: string, data: string) {
  return { event: eventType, data };
}

describe('decodeAnthropicChunk', () => {
  it('decodes text-delta from content_block_delta with text_delta', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_delta',
        '{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}',
      ),
    );
    expect(result).toHaveLength(1);
    expect((result?.[0] as TextDeltaChunk).type).toBe('text-delta');
    expect((result?.[0] as TextDeltaChunk).textDelta).toBe('Hello');
  });

  it('decodes tool-call-delta from input_json_delta', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_delta',
        '{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":\\"London\\"}"}}',
      ),
    );
    expect(result).toHaveLength(1);
    const tcd = result?.[0] as ToolCallDeltaChunk;
    expect(tcd.type).toBe('tool-call-delta');
    expect(tcd.delta).toBe('{"city":"London"}');
    expect(tcd.providerIndex).toBe('1');
  });

  it('decodes tool-call from content_block_start with tool_use', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_start',
        '{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"get_weather","input":{"city":"London"}}}',
      ),
    );
    expect(result).toHaveLength(1);
    const tc = result?.[0] as ToolCallChunk;
    expect(tc.type).toBe('tool-call');
    expect(tc.toolCall.id).toBe('toolu_1');
    expect(tc.toolCall.function.name).toBe('get_weather');
    expect(tc.providerIndex).toBe('1');
  });

  it('tool-call and tool-call-delta share the same providerIndex for correlation (regression)', () => {
    // Regression test: previously the tool-call chunk's id (block.id, e.g.
    // "toolu_1") and the tool-call-delta chunk's toolCallId (payload.index,
    // e.g. "1") were different values with no shared key, so a consumer
    // could never correlate deltas back to their originating tool call by
    // id alone. `providerIndex` is the shared key both chunk types now carry.
    const start = decodeAnthropicChunk(
      event(
        'content_block_start',
        '{"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_99","name":"search","input":{}}}',
      ),
    );
    const delta = decodeAnthropicChunk(
      event(
        'content_block_delta',
        '{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{}"}}',
      ),
    );
    const tc = start?.[0] as ToolCallChunk;
    const tcd = delta?.[0] as ToolCallDeltaChunk;
    expect(tc.providerIndex).toBe(tcd.providerIndex);
  });

  it('decodes finish from message_delta with stop_reason=end_turn', () => {
    const result = decodeAnthropicChunk(
      event(
        'message_delta',
        '{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":15}}',
      ),
    );
    expect(result).toHaveLength(1);
    const finish = result?.[0] as FinishChunk;
    expect(finish.type).toBe('finish');
    expect(finish.finishReason).toBe('stop');
    expect(finish.usage?.completionTokens).toBe(15);
  });

  it('maps stop_reason=max_tokens to finish reason length', () => {
    const result = decodeAnthropicChunk(
      event(
        'message_delta',
        '{"type":"message_delta","delta":{"stop_reason":"max_tokens","stop_sequence":null},"usage":{"output_tokens":100}}',
      ),
    );
    expect((result?.[0] as FinishChunk).finishReason).toBe('length');
  });

  it('maps stop_reason=tool_use to finish reason tool-calls', () => {
    const result = decodeAnthropicChunk(
      event(
        'message_delta',
        '{"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":10}}',
      ),
    );
    expect((result?.[0] as FinishChunk).finishReason).toBe('tool-calls');
  });

  it('decodes message_start as metadata', () => {
    const result = decodeAnthropicChunk(
      event(
        'message_start',
        '{"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"claude-sonnet-4-20250514","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":1}}}',
      ),
    );
    expect(result).toHaveLength(1);
    const meta = result?.[0] as MetadataChunk;
    expect(meta.type).toBe('metadata');
    expect(meta.metadata.provider).toBe('anthropic');
    expect(meta.metadata.model).toBe('claude-sonnet-4-20250514');
  });

  it('decodes content_block_start for text as metadata', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_start',
        '{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
      ),
    );
    expect(result).toHaveLength(1);
    expect((result?.[0] as MetadataChunk).type).toBe('metadata');
  });

  it('decodes error event', () => {
    const result = decodeAnthropicChunk(
      event('error', '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'),
    );
    expect(result).toHaveLength(1);
    const err = result?.[0] as ErrorChunk;
    expect(err.type).toBe('error');
    expect(err.error).toBe('Overloaded');
    expect(err.code).toBe('API_ERROR');
  });

  it('returns [] for content_block_stop (recognized format, nothing to emit)', () => {
    const result = decodeAnthropicChunk(
      event('content_block_stop', '{"type":"content_block_stop","index":0}'),
    );
    expect(result).toEqual([]);
  });

  it('returns [] for message_stop', () => {
    const result = decodeAnthropicChunk(event('message_stop', '{"type":"message_stop"}'));
    expect(result).toEqual([]);
  });

  it('returns [] for ping', () => {
    const result = decodeAnthropicChunk(event('ping', '{}'));
    expect(result).toEqual([]);
  });

  it('decodes content_block_start for thinking as metadata', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_start',
        '{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}',
      ),
    );
    expect(result).toHaveLength(1);
    const meta = result?.[0] as MetadataChunk;
    expect(meta.type).toBe('metadata');
    expect(meta.metadata.contentType).toBe('thinking');
  });

  it('decodes thinking_delta as a reasoning-delta chunk', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_delta',
        '{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Let me work through this."}}',
      ),
    );
    expect(result).toHaveLength(1);
    const reasoning = result?.[0] as ReasoningDeltaChunk;
    expect(reasoning.type).toBe('reasoning-delta');
    expect(reasoning.textDelta).toBe('Let me work through this.');
    expect(reasoning.signature).toBeUndefined();
  });

  it('decodes signature_delta as a reasoning-delta chunk carrying only a signature', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_delta',
        '{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"abc123"}}',
      ),
    );
    expect(result).toHaveLength(1);
    const reasoning = result?.[0] as ReasoningDeltaChunk;
    expect(reasoning.type).toBe('reasoning-delta');
    expect(reasoning.textDelta).toBe('');
    expect(reasoning.signature).toBe('abc123');
  });

  it('returns [] for an unhandled content_block_start type (forward-compatible)', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_start',
        '{"type":"content_block_start","index":0,"content_block":{"type":"some_future_block_type"}}',
      ),
    );
    expect(result).toEqual([]);
  });

  it('returns null for non-Anthropic format', () => {
    const result = decodeAnthropicChunk(
      event('', '{"object":"chat.completion.chunk","choices":[]}'),
    );
    expect(result).toBeNull();
  });
});
