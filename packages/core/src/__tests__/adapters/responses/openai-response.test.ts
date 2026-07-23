import { describe, expect, it } from 'vitest';
import { decodeOpenAIResponse } from '../../../stream/adapters/responses/openai-response.js';
import type { FinishChunk, TextDeltaChunk, ToolCallChunk } from '../../../types.js';

describe('decodeOpenAIResponse', () => {
  it('decodes a simple text response', () => {
    const result = decodeOpenAIResponse({
      object: 'chat.completion',
      choices: [
        { index: 0, message: { role: 'assistant', content: 'Hello!' }, finish_reason: 'stop' },
      ],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
    });

    expect(result).not.toBeNull();
    expect((result?.[0] as TextDeltaChunk).textDelta).toBe('Hello!');
    const finish = result?.[1] as FinishChunk;
    expect(finish.type).toBe('finish');
    expect(finish.finishReason).toBe('stop');
    expect(finish.usage?.totalTokens).toBe(7);
  });

  it('decodes tool calls (complete, no deltas needed)', () => {
    const result = decodeOpenAIResponse({
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: { name: 'get_weather', arguments: '{"city":"NYC"}' },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    });

    const toolCall = result?.[0] as ToolCallChunk;
    expect(toolCall.type).toBe('tool-call');
    expect(toolCall.toolCall.id).toBe('call_1');
    expect(toolCall.toolCall.function.name).toBe('get_weather');
  });

  it('decodes multiple choices', () => {
    const result = decodeOpenAIResponse({
      object: 'chat.completion',
      choices: [
        { index: 0, message: { role: 'assistant', content: 'A' }, finish_reason: 'stop' },
        { index: 1, message: { role: 'assistant', content: 'B' }, finish_reason: 'stop' },
      ],
    });

    const finishes = result?.filter((c) => c.type === 'finish');
    expect(finishes).toHaveLength(2);
  });

  it('returns null for a non-OpenAI-response payload', () => {
    expect(decodeOpenAIResponse({ candidates: [] })).toBeNull();
    expect(decodeOpenAIResponse({ type: 'message', content: [] })).toBeNull();
  });
});
