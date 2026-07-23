import { describe, expect, it } from 'vitest';
import type {
  Message,
  StreamChunk,
  StreamingState,
  ToolCall,
  ToolCallState,
  ToolResult,
} from '../types.js';

// ---------------------------------------------------------------------------
// Message construction
// ---------------------------------------------------------------------------

describe('Message', () => {
  it('constructs a basic user message', () => {
    const msg: Message = {
      id: 'msg-1',
      role: 'user',
      content: 'Hello, world!',
    };
    expect(msg.id).toBe('msg-1');
    expect(msg.role).toBe('user');
    expect(msg.content).toBe('Hello, world!');
  });

  it('constructs an assistant message with tool calls', () => {
    const toolCall: ToolCall = {
      id: 'tc-1',
      type: 'function',
      function: { name: 'get_weather', arguments: '{"city":"London"}' },
    };

    const msg: Message = {
      id: 'msg-2',
      role: 'assistant',
      content: '',
      toolCalls: [toolCall],
    };

    expect(msg.toolCalls).toHaveLength(1);
    expect(msg.toolCalls?.[0].function.name).toBe('get_weather');
  });

  it('constructs a tool result message', () => {
    const result: ToolResult = {
      toolCallId: 'tc-1',
      toolName: 'get_weather',
      result: { temp: 22, unit: 'celsius' },
    };

    const msg: Message = {
      id: 'msg-3',
      role: 'tool',
      content: JSON.stringify(result.result),
      toolResults: [result],
    };

    expect(msg.toolResults).toHaveLength(1);
    expect(msg.toolResults?.[0].toolName).toBe('get_weather');
  });
});

// ---------------------------------------------------------------------------
// StreamChunk — discriminated union narrowing
// ---------------------------------------------------------------------------

describe('StreamChunk (discriminated union)', () => {
  it('narrows TextDeltaChunk correctly', () => {
    const chunk: StreamChunk = { type: 'text-delta', textDelta: 'Hello' };
    if (chunk.type === 'text-delta') {
      expect(chunk.textDelta).toBe('Hello');
    }
  });

  it('narrows ToolCallChunk correctly', () => {
    const chunk: StreamChunk = {
      type: 'tool-call',
      toolCall: { id: 'tc-1', type: 'function', function: { name: 'search', arguments: '{}' } },
    };
    if (chunk.type === 'tool-call') {
      expect(chunk.toolCall.function.name).toBe('search');
    }
  });

  it('narrows FinishChunk with usage', () => {
    const chunk: StreamChunk = {
      type: 'finish',
      finishReason: 'stop',
      usage: { promptTokens: 50, completionTokens: 100, totalTokens: 150 },
    };
    if (chunk.type === 'finish') {
      expect(chunk.finishReason).toBe('stop');
      expect(chunk.usage?.totalTokens).toBe(150);
    }
  });

  it('narrows ErrorChunk with code', () => {
    const chunk: StreamChunk = {
      type: 'error',
      error: 'Rate limit exceeded',
      code: 'RATE_LIMIT',
    };
    if (chunk.type === 'error') {
      expect(chunk.error).toBe('Rate limit exceeded');
      expect(chunk.code).toBe('RATE_LIMIT');
    }
  });

  it('switch exhaustiveness check works for all chunk types', () => {
    // Use type assertion to prevent narrowing to the specific
    // union member — this ensures all cases are reachable.
    const chunk = { type: 'finish', finishReason: 'stop' } as StreamChunk;
    switch (chunk.type) {
      case 'text-delta':
        expect(chunk.textDelta).toBeDefined();
        break;
      case 'tool-call-delta':
        expect(chunk.delta).toBeDefined();
        break;
      case 'tool-call':
        expect(chunk.toolCall).toBeDefined();
        break;
      case 'tool-result':
        expect(chunk.toolResult).toBeDefined();
        break;
      case 'error':
        expect(chunk.error).toBeDefined();
        break;
      case 'finish':
        expect(chunk.finishReason).toBeDefined();
        break;
      case 'metadata':
        expect(chunk.metadata).toBeDefined();
        break;
      case 'reasoning-delta':
        expect(chunk.textDelta).toBeDefined();
        break;
      default: {
        // Exhaustiveness check — if we add a new chunk type,
        // TypeScript will error here.
        const _exhaustive: never = chunk;
        expect(_exhaustive).toBeUndefined();
      }
    }
  });
});

// ---------------------------------------------------------------------------
// State machine value types
// ---------------------------------------------------------------------------

describe('StreamingState', () => {
  it('accepts valid lifecycle states', () => {
    const states: StreamingState[] = [
      'idle',
      'connecting',
      'streaming',
      'aborted',
      'error',
      'done',
    ];
    expect(states).toHaveLength(6);
    for (const s of states) {
      const _valid: StreamingState = s;
      expect(_valid).toBe(s);
    }
  });
});

describe('ToolCallState', () => {
  it('accepts valid tool call states', () => {
    const states: ToolCallState[] = ['pending', 'executing', 'success', 'error'];
    expect(states).toHaveLength(4);
    for (const s of states) {
      const _valid: ToolCallState = s;
      expect(_valid).toBe(s);
    }
  });
});
