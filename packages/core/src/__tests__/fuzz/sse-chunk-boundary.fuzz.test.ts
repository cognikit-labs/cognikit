/**
 * Property-based fuzzing of chunk-boundary handling. The network can split a
 * response at any byte — mid-line, mid-field, or inside a multi-byte UTF-8
 * character. For each sample stream, decode it in one piece for ground
 * truth, then re-split the same bytes at random offsets and check the
 * decoded chunks are identical.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { collectStreamChunks } from '../../stream/chunk-decoder.js';

const sse = (...lines: string[]) => lines.map((l) => `data: ${l}\n\n`).join('');

/** Realistic CogniKit-protocol streams a backend might send. */
const SAMPLES: Record<string, string> = {
  'text with unicode': sse(
    '{"type":"metadata","metadata":{"model":"m1"}}',
    '{"type":"text-delta","textDelta":"Héllo, "}',
    '{"type":"text-delta","textDelta":"wörld — 你好 👋"}',
    '{"type":"finish","finishReason":"stop","usage":{"promptTokens":5,"completionTokens":7,"totalTokens":12}}',
  ),
  'parallel tool calls': sse(
    '{"type":"tool-call","toolCall":{"id":"a","type":"function","function":{"name":"weather","arguments":""}}}',
    '{"type":"tool-call","toolCall":{"id":"b","type":"function","function":{"name":"time","arguments":"{}"}}}',
    '{"type":"tool-call-delta","toolCallId":"a","delta":"{\\"city\\":"}',
    '{"type":"tool-call-delta","toolCallId":"a","delta":"\\"Zürich\\"}"}',
    '{"type":"finish","finishReason":"tool-calls"}',
    '[DONE]',
  ),
  'reasoning, comments, named events and CRLF':
    ': keep-alive\r\n\r\n' +
    'event: reasoning\r\ndata: {"type":"reasoning-delta","textDelta":"Thinking…"}\r\n\r\n' +
    'data: {"type":"reasoning-delta","textDelta":"","signature":"sig=="}\r\n\r\n' +
    'data: {"type":"text-delta",\r\ndata: "textDelta":"multi-line data"}\r\n\r\n' +
    'data: {"type":"finish","finishReason":"stop"}\r\n\r\n',
};

function streamFromFragments(bytes: Uint8Array, splitPoints: number[]): ReadableStream<Uint8Array> {
  const sorted = [...new Set(splitPoints.filter((p) => p > 0 && p < bytes.length))].sort(
    (a, b) => a - b,
  );
  const boundaries = [0, ...sorted, bytes.length];

  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < boundaries.length - 1; i++) {
        const start = boundaries[i];
        const end = boundaries[i + 1];
        if (end > start) {
          controller.enqueue(bytes.subarray(start, end));
        }
      }
      controller.close();
    },
  });
}

describe('SSE chunk-boundary fuzzing', () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    const bytes = new TextEncoder().encode(text);

    it(`${name}: decoded output is independent of network fragmentation`, async () => {
      const groundTruth = await collectStreamChunks(streamFromFragments(bytes, []));

      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.integer({ min: 1, max: bytes.length - 1 }), { maxLength: 12 }),
          async (splitPoints) => {
            const fragmented = await collectStreamChunks(streamFromFragments(bytes, splitPoints));
            expect(fragmented).toEqual(groundTruth);
          },
        ),
        { numRuns: 25, seed: 42 },
      );
    });

    it(`${name}: survives one-byte-at-a-time fragmentation`, async () => {
      const groundTruth = await collectStreamChunks(streamFromFragments(bytes, []));
      const everyByte = Array.from({ length: bytes.length - 1 }, (_, i) => i + 1);
      const fragmented = await collectStreamChunks(streamFromFragments(bytes, everyByte));
      expect(fragmented).toEqual(groundTruth);
    });

    it(`${name}: survives a split exactly on the blank-line event terminator`, async () => {
      const text = new TextDecoder().decode(bytes);
      const blankLineOffsets: number[] = [];
      let searchFrom = 0;
      for (;;) {
        const idx = text.indexOf('\n\n', searchFrom);
        if (idx === -1) break;
        blankLineOffsets.push(idx + 1); // split between the two newlines
        searchFrom = idx + 2;
      }
      if (blankLineOffsets.length === 0) return; // nothing to split on

      const groundTruth = await collectStreamChunks(streamFromFragments(bytes, []));
      const fragmented = await collectStreamChunks(streamFromFragments(bytes, blankLineOffsets));
      expect(fragmented).toEqual(groundTruth);
    });
  }

  it('every sample decodes without error chunks', async () => {
    for (const text of Object.values(SAMPLES)) {
      const bytes = new TextEncoder().encode(text);
      const chunks = await collectStreamChunks(streamFromFragments(bytes, []));
      expect(chunks.length).toBeGreaterThan(2);
      expect(chunks.filter((c) => c.type === 'error')).toEqual([]);
    }
  });

  it('survives a split mid-UTF-8-multibyte-sequence', async () => {
    // "café" — the é is a 2-byte UTF-8 sequence (0xC3 0xA9). Splitting
    // between those two bytes is exactly the kind of network fragmentation
    // that can corrupt naive byte-to-string decoding if TextDecoder isn't
    // used in streaming mode across chunk boundaries.
    const payload = 'data: {"type":"text-delta","textDelta":"café"}\n\n';
    const bytes = new TextEncoder().encode(payload);
    const cIndex = payload.indexOf('café');
    // Byte offset of the é's first byte within the UTF-8 encoding.
    const splitByte = new TextEncoder().encode(payload.slice(0, cIndex + 3)).length + 1;

    const groundTruth = await collectStreamChunks(streamFromFragments(bytes, []));
    const fragmented = await collectStreamChunks(streamFromFragments(bytes, [splitByte]));
    expect(fragmented).toEqual(groundTruth);
    expect((groundTruth[0] as { textDelta: string }).textDelta).toBe('café');
  });
});
