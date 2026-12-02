import { describe, expect, it } from 'vitest';
import {
  accumulateReasoning,
  accumulateToolCall,
  finalizeToolCalls,
  usageFromChunk,
} from '../stream/accumulate.js';
import type { StreamChunk, ToolCall } from '../types.js';

describe('accumulateToolCall', () => {
  it('appends deltas to the matching call without mutating the input', () => {
    const start: ToolCall[] = [];
    const a = accumulateToolCall(start, {
      type: 'tool-call',
      toolCall: { id: 't1', type: 'function', function: { name: 'f', arguments: '{"a":' } },
    });
    const b = accumulateToolCall(a, { type: 'tool-call-delta', toolCallId: 't1', delta: '1}' });
    expect(start).toEqual([]);
    expect(a[0].function.arguments).toBe('{"a":');
    expect(b[0].function.arguments).toBe('{"a":1}');
  });

  it('keeps argument text for a delta whose call was never announced', () => {
    const result = accumulateToolCall([], {
      type: 'tool-call-delta',
      toolCallId: 'x',
      delta: '{}',
    });
    expect(result).toEqual([
      { id: 'x', type: 'function', function: { name: '', arguments: '{}' } },
    ]);
  });

  it('ignores unrelated chunks', () => {
    const calls: ToolCall[] = [];
    expect(accumulateToolCall(calls, { type: 'text-delta', textDelta: 'x' })).toBe(calls);
  });
});

describe('finalizeToolCalls', () => {
  it('turns empty arguments into "{}"', () => {
    const [tc] = finalizeToolCalls([
      { id: 't', type: 'function', function: { name: 'f', arguments: '' } },
    ]);
    expect(tc.function.arguments).toBe('{}');
  });
});

describe('accumulateReasoning', () => {
  const fold = (chunks: StreamChunk[]) => chunks.reduce(accumulateReasoning, []);

  it('closes a block on signature and starts a new one afterwards', () => {
    expect(
      fold([
        { type: 'reasoning-delta', textDelta: 'a' },
        { type: 'reasoning-delta', textDelta: 'b' },
        { type: 'reasoning-delta', textDelta: '', signature: 's1' },
        { type: 'reasoning-delta', textDelta: 'c' },
      ]),
    ).toEqual([{ text: 'ab', signature: 's1' }, { text: 'c' }]);
  });
});

describe('usageFromChunk', () => {
  const usage = { promptTokens: 1, completionTokens: 2, totalTokens: 3 };

  it('reads finish usage and usage metadata events', () => {
    expect(usageFromChunk({ type: 'finish', finishReason: 'stop', usage })).toEqual(usage);
    expect(usageFromChunk({ type: 'metadata', metadata: { event: 'usage', usage } })).toEqual(
      usage,
    );
    expect(usageFromChunk({ type: 'metadata', metadata: { usage } })).toBeUndefined();
  });
});
