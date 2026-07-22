import { describe, expect, it } from 'vitest';
import { decodeAnthropicChunk } from '../../stream/adapters/anthropic.js';
import type {
  ErrorChunk,
  FinishChunk,
  MetadataChunk,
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
    expect(result).not.toBeNull();
    expect((result as TextDeltaChunk).type).toBe('text-delta');
    expect((result as TextDeltaChunk).textDelta).toBe('Hello');
  });

  it('decodes tool-call-delta from input_json_delta', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_delta',
        '{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":\\"London\\"}"}}',
      ),
    );
    expect(result).not.toBeNull();
    const tcd = result as ToolCallDeltaChunk;
    expect(tcd.type).toBe('tool-call-delta');
    expect(tcd.delta).toBe('{"city":"London"}');
  });

  it('decodes tool-call from content_block_start with tool_use', () => {
    const result = decodeAnthropicChunk(
      event(
        'content_block_start',
        '{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"get_weather","input":{"city":"London"}}}',
      ),
    );
    expect(result).not.toBeNull();
    const tc = result as ToolCallChunk;
    expect(tc.type).toBe('tool-call');
    expect(tc.toolCall.id).toBe('toolu_1');
    expect(tc.toolCall.function.name).toBe('get_weather');
  });

  it('decodes finish from message_delta with stop_reason=end_turn', () => {
    const result = decodeAnthropicChunk(
      event(
        'message_delta',
        '{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":15}}',
      ),
    );
    expect(result).not.toBeNull();
    const finish = result as FinishChunk;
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
    expect((result as FinishChunk).finishReason).toBe('length');
  });

  it('maps stop_reason=tool_use to finish reason tool-calls', () => {
    const result = decodeAnthropicChunk(
      event(
        'message_delta',
        '{"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":10}}',
      ),
    );
    expect((result as FinishChunk).finishReason).toBe('tool-calls');
  });

  it('decodes message_start as metadata', () => {
    const result = decodeAnthropicChunk(
      event(
        'message_start',
        '{"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"claude-sonnet-4-20250514","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":1}}}',
      ),
    );
    expect(result).not.toBeNull();
    const meta = result as MetadataChunk;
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
    expect(result).not.toBeNull();
    expect((result as MetadataChunk).type).toBe('metadata');
  });

  it('decodes error event', () => {
    const result = decodeAnthropicChunk(
      event('error', '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'),
    );
    expect(result).not.toBeNull();
    const err = result as ErrorChunk;
    expect(err.type).toBe('error');
    expect(err.error).toBe('Overloaded');
    expect(err.code).toBe('API_ERROR');
  });

  it('returns null for content_block_stop', () => {
    const result = decodeAnthropicChunk(
      event('content_block_stop', '{"type":"content_block_stop","index":0}'),
    );
    expect(result).toBeNull();
  });

  it('returns null for message_stop', () => {
    const result = decodeAnthropicChunk(event('message_stop', '{"type":"message_stop"}'));
    expect(result).toBeNull();
  });

  it('returns null for ping', () => {
    const result = decodeAnthropicChunk(event('ping', '{}'));
    expect(result).toBeNull();
  });

  it('returns null for non-Anthropic format', () => {
    const result = decodeAnthropicChunk(
      event('', '{"object":"chat.completion.chunk","choices":[]}'),
    );
    expect(result).toBeNull();
  });
});
