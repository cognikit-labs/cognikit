import { describe, expect, it } from 'vitest';
import { decodeGeminiChunk } from '../../stream/adapters/gemini.js';
import type { FinishChunk, MetadataChunk, TextDeltaChunk, ToolCallChunk } from '../../types.js';

function event(data: string) {
  return { event: '', data };
}

describe('decodeGeminiChunk', () => {
  it('decodes text-delta from candidates content parts', () => {
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[{"text":"Hello World"}],"role":"model"},"finishReason":null,"index":0}]}',
      ),
    );
    expect(result).toHaveLength(1);
    expect((result?.[0] as TextDeltaChunk).type).toBe('text-delta');
    expect((result?.[0] as TextDeltaChunk).textDelta).toBe('Hello World');
  });

  it('combines multiple text parts into single text-delta', () => {
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[{"text":"Hello"},{"text":" World"}],"role":"model"},"finishReason":null,"index":0}]}',
      ),
    );
    expect(result).toHaveLength(1);
    expect((result?.[0] as TextDeltaChunk).textDelta).toBe('Hello World');
  });

  it('decodes finish with STOP reason and usage', () => {
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[{"text":"Hi"}],"role":"model"},"finishReason":"STOP","index":0}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}',
      ),
    );
    // The text in the same event as finishReason must not be dropped (regression).
    expect(result).toHaveLength(2);
    expect((result?.[0] as TextDeltaChunk).textDelta).toBe('Hi');
    const finish = result?.[1] as FinishChunk;
    expect(finish.type).toBe('finish');
    expect(finish.finishReason).toBe('stop');
    expect(finish.usage).toEqual({
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
    });
  });

  it('maps MAX_TOKENS finish reason', () => {
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[],"role":"model"},"finishReason":"MAX_TOKENS","index":0}]}',
      ),
    );
    expect((result?.[0] as FinishChunk).finishReason).toBe('length');
  });

  it('maps SAFETY finish reason to content-filter', () => {
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[],"role":"model"},"finishReason":"SAFETY","index":0}]}',
      ),
    );
    expect((result?.[0] as FinishChunk).finishReason).toBe('content-filter');
  });

  it('decodes function call as tool-call', () => {
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[{"functionCall":{"name":"get_weather","args":{"city":"London"}}}],"role":"model"},"finishReason":null,"index":0}]}',
      ),
    );
    expect(result).toHaveLength(1);
    const tc = result?.[0] as ToolCallChunk;
    expect(tc.type).toBe('tool-call');
    expect(tc.toolCall.function.name).toBe('get_weather');
  });

  it('decodes multiple parallel function calls in one candidate (regression)', () => {
    // Regression test: previously the loop returned on the first
    // functionCall part found, silently dropping any subsequent ones.
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[' +
          '{"functionCall":{"name":"get_weather","args":{"city":"London"}}},' +
          '{"functionCall":{"name":"get_time","args":{"tz":"UTC"}}}' +
          '],"role":"model"},"finishReason":null,"index":0}]}',
      ),
    );
    expect(result).toHaveLength(2);
    const [first, second] = result as ToolCallChunk[];
    expect(first.toolCall.function.name).toBe('get_weather');
    expect(second.toolCall.function.name).toBe('get_time');
    // Different parts must not collide on the same synthesized id.
    expect(first.toolCall.id).not.toBe(second.toolCall.id);
  });

  it('decodes multiple candidates in one event (regression)', () => {
    // Regression test: previously only `candidates[0]` was ever read.
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[' +
          '{"content":{"parts":[{"text":"Candidate zero"}],"role":"model"},"finishReason":null,"index":0},' +
          '{"content":{"parts":[{"text":"Candidate one"}],"role":"model"},"finishReason":null,"index":1}' +
          ']}',
      ),
    );
    expect(result).toHaveLength(2);
    const [first, second] = result as TextDeltaChunk[];
    expect(first.textDelta).toBe('Candidate zero');
    expect(first.index).toBe(0);
    expect(second.textDelta).toBe('Candidate one');
    expect(second.index).toBe(1);
  });

  it('decodes usage-only chunk as metadata', () => {
    const result = decodeGeminiChunk(
      event(
        '{"candidates":[{"content":{"parts":[],"role":"model"},"finishReason":null,"index":0}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}',
      ),
    );
    expect(result).toHaveLength(1);
    const meta = result?.[0] as MetadataChunk;
    expect(meta.type).toBe('metadata');
    expect(meta.metadata.event).toBe('usage');
  });

  it('returns null for empty candidates array', () => {
    const result = decodeGeminiChunk(event('{"candidates":[]}'));
    expect(result).toBeNull();
  });

  it('returns null for non-Gemini format', () => {
    const result = decodeGeminiChunk(event('{"object":"chat.completion.chunk","choices":[]}'));
    expect(result).toBeNull();
  });

  it('returns null for invalid JSON', () => {
    const result = decodeGeminiChunk(event('not json'));
    expect(result).toBeNull();
  });
});
