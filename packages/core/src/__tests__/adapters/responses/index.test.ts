import { describe, expect, it } from 'vitest';
import { decodeResponse } from '../../../stream/adapters/responses/index.js';
import type { FinishChunk, TextDeltaChunk, ToolCallChunk } from '../../../types.js';

describe('decodeResponse (registry)', () => {
  it('routes an OpenAI-shaped payload to the OpenAI decoder', () => {
    const result = decodeResponse({
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Hi' }, finish_reason: 'stop' }],
    });
    expect((result[0] as TextDeltaChunk).textDelta).toBe('Hi');
  });

  it('routes an Anthropic-shaped payload to the Anthropic decoder', () => {
    const result = decodeResponse({
      type: 'message',
      content: [{ type: 'text', text: 'Hi' }],
      stop_reason: 'end_turn',
    });
    expect((result[0] as TextDeltaChunk).textDelta).toBe('Hi');
  });

  it('routes a Gemini-shaped payload to the Gemini decoder', () => {
    const result = decodeResponse({
      candidates: [
        { content: { parts: [{ text: 'Hi' }], role: 'model' }, finishReason: 'STOP', index: 0 },
      ],
    });
    expect((result[0] as TextDeltaChunk).textDelta).toBe('Hi');
    expect((result[1] as FinishChunk).type).toBe('finish');
  });

  it('routes a CogniKit-native-shaped payload to the native decoder', () => {
    const result = decodeResponse({
      message: { content: 'Hi', toolCalls: [] },
      finishReason: 'stop',
    });
    expect((result[0] as TextDeltaChunk).textDelta).toBe('Hi');
  });

  it('returns an UNKNOWN_FORMAT error chunk for an unrecognized payload', () => {
    const result = decodeResponse({ nothing: 'recognizable' });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe('error');
    expect((result[0] as { code?: string }).code).toBe('UNKNOWN_FORMAT');
  });

  it('decodes a native tool call', () => {
    const result = decodeResponse({
      message: {
        content: '',
        toolCalls: [
          { id: 'tc-1', type: 'function', function: { name: 'search', arguments: '{}' } },
        ],
      },
      finishReason: 'tool-calls',
    });
    const toolCall = result[0] as ToolCallChunk;
    expect(toolCall.toolCall.id).toBe('tc-1');
  });
});
