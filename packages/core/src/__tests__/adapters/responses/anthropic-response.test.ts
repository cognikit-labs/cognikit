import { describe, expect, it } from 'vitest';
import { decodeAnthropicResponse } from '../../../stream/adapters/responses/anthropic-response.js';
import type {
  FinishChunk,
  ReasoningDeltaChunk,
  TextDeltaChunk,
  ToolCallChunk,
} from '../../../types.js';

describe('decodeAnthropicResponse', () => {
  it('decodes a simple text response', () => {
    const result = decodeAnthropicResponse({
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text: 'Hello!' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 3 },
    });

    expect(result).not.toBeNull();
    expect((result?.[0] as TextDeltaChunk).textDelta).toBe('Hello!');
    const finish = result?.[1] as FinishChunk;
    expect(finish.finishReason).toBe('stop');
    expect(finish.usage?.totalTokens).toBe(13);
  });

  it('decodes a tool_use block', () => {
    const result = decodeAnthropicResponse({
      type: 'message',
      content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'NYC' } }],
      stop_reason: 'tool_use',
    });

    const toolCall = result?.[0] as ToolCallChunk;
    expect(toolCall.toolCall.id).toBe('toolu_1');
    expect((result?.[1] as FinishChunk).finishReason).toBe('tool-calls');
  });

  it('decodes a thinking block with a signature', () => {
    const result = decodeAnthropicResponse({
      type: 'message',
      content: [
        { type: 'thinking', thinking: 'Let me think...', signature: 'sig-1' },
        { type: 'text', text: 'Answer.' },
      ],
      stop_reason: 'end_turn',
    });

    const reasoning = result?.[0] as ReasoningDeltaChunk;
    expect(reasoning.type).toBe('reasoning-delta');
    expect(reasoning.textDelta).toBe('Let me think...');
    expect(reasoning.signature).toBe('sig-1');
  });

  it('returns null for a non-message payload', () => {
    expect(decodeAnthropicResponse({ object: 'chat.completion', choices: [] })).toBeNull();
  });
});
