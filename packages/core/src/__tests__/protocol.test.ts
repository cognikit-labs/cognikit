import { describe, expect, it } from 'vitest';
import { decodeChunk, decodeResponse } from '../stream/protocol.js';
import type { ErrorChunk, StreamChunk } from '../types.js';

const decode = (data: string): StreamChunk[] => decodeChunk({ event: '', data });
const codeOf = (chunks: StreamChunk[]) => (chunks[0] as ErrorChunk).code;

describe('decodeChunk — valid chunks', () => {
  it('decodes every chunk type', () => {
    expect(decode('{"type":"text-delta","textDelta":"Hi","index":1}')).toEqual([
      { type: 'text-delta', textDelta: 'Hi', index: 1 },
    ]);
    expect(decode('{"type":"reasoning-delta","textDelta":"","signature":"s"}')).toEqual([
      { type: 'reasoning-delta', textDelta: '', signature: 's' },
    ]);
    expect(
      decode('{"type":"tool-call","toolCall":{"id":"t","function":{"name":"f","arguments":"{}"}}}'),
    ).toEqual([
      {
        type: 'tool-call',
        toolCall: { id: 't', type: 'function', function: { name: 'f', arguments: '{}' } },
      },
    ]);
    expect(decode('{"type":"tool-call-delta","toolCallId":"t","delta":"{"}')).toEqual([
      { type: 'tool-call-delta', toolCallId: 't', delta: '{' },
    ]);
    expect(
      decode(
        '{"type":"tool-result","toolResult":{"toolCallId":"t","toolName":"f","result":{"ok":1}}}',
      ),
    ).toEqual([
      { type: 'tool-result', toolResult: { toolCallId: 't', toolName: 'f', result: { ok: 1 } } },
    ]);
    expect(decode('{"type":"error","error":"boom","code":"X"}')).toEqual([
      { type: 'error', error: 'boom', code: 'X' },
    ]);
    expect(decode('{"type":"metadata","metadata":{"a":1}}')).toEqual([
      { type: 'metadata', metadata: { a: 1 } },
    ]);
  });

  it('defaults a missing tool-call arguments string to empty', () => {
    const [chunk] = decode('{"type":"tool-call","toolCall":{"id":"t","function":{"name":"f"}}}');
    expect(chunk).toEqual(
      expect.objectContaining({
        toolCall: expect.objectContaining({ function: { name: 'f', arguments: '' } }),
      }),
    );
  });

  it('normalizes finish: unknown reason becomes stop, totalTokens is computed', () => {
    expect(
      decode(
        '{"type":"finish","finishReason":"weird","usage":{"promptTokens":2,"completionTokens":3}}',
      ),
    ).toEqual([
      {
        type: 'finish',
        finishReason: 'stop',
        usage: { promptTokens: 2, completionTokens: 3, totalTokens: 5 },
      },
    ]);
  });
});

describe('decodeChunk — what backends get wrong', () => {
  it('ignores [DONE] and empty data', () => {
    expect(decode('[DONE]')).toEqual([]);
    expect(decode('')).toEqual([]);
  });

  it('skips unknown chunk types (forward compatible)', () => {
    expect(decode('{"type":"something-new","x":1}')).toEqual([]);
  });

  it('reports invalid JSON as PARSE_ERROR', () => {
    expect(codeOf(decode('{not json'))).toBe('PARSE_ERROR');
  });

  it('reports a missing type or a non-object as INVALID_CHUNK', () => {
    expect(codeOf(decode('{"textDelta":"x"}'))).toBe('INVALID_CHUNK');
    expect(codeOf(decode('[1,2]'))).toBe('INVALID_CHUNK');
  });

  it('reports missing required fields as INVALID_CHUNK with a hint', () => {
    const [chunk] = decode('{"type":"text-delta","delta":"x"}');
    expect(chunk).toEqual(
      expect.objectContaining({
        code: 'INVALID_CHUNK',
        error: expect.stringContaining('"textDelta"'),
      }),
    );
    expect(codeOf(decode('{"type":"tool-call","toolCall":{"function":{"name":"f"}}}'))).toBe(
      'INVALID_CHUNK',
    );
    expect(codeOf(decode('{"type":"tool-call-delta","toolCallId":"t"}'))).toBe('INVALID_CHUNK');
    expect(codeOf(decode('{"type":"tool-result","toolResult":{}}'))).toBe('INVALID_CHUNK');
  });

  it('rejects provider formats it no longer decodes (e.g. OpenAI)', () => {
    expect(codeOf(decode('{"object":"chat.completion.chunk","choices":[]}'))).toBe('INVALID_CHUNK');
  });
});

describe('decodeResponse', () => {
  it('turns a message body into text, tool-call and finish chunks', () => {
    expect(
      decodeResponse({
        message: {
          content: 'Hi',
          toolCalls: [{ id: 't', function: { name: 'f', arguments: '{}' } }],
        },
        finishReason: 'tool-calls',
      }),
    ).toEqual([
      { type: 'text-delta', textDelta: 'Hi' },
      {
        type: 'tool-call',
        toolCall: { id: 't', type: 'function', function: { name: 'f', arguments: '{}' } },
      },
      { type: 'finish', finishReason: 'tool-calls' },
    ]);
  });

  it('reports a body without a message object as INVALID_CHUNK', () => {
    expect(codeOf(decodeResponse({ content: 'Hi' }))).toBe('INVALID_CHUNK');
    expect(codeOf(decodeResponse(null))).toBe('INVALID_CHUNK');
  });
});
