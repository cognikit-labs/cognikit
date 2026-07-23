/**
 * Property-based fuzzing of SSE chunk-boundary handling.
 *
 * The network can split a response into TCP/HTTP chunks at any byte
 * offset — including mid-line, mid-field, or mid-UTF-8-multibyte-sequence.
 * `sse-parser.ts` has hand-written tests for this using synthetic strings,
 * but real wire-format bugs are easiest to miss when you only fuzz text
 * you made up yourself. This suite fuzzes REAL recorded (or hand-crafted,
 * pending-live-verification) fixture bytes instead: for each fixture, it
 * establishes ground truth by decoding the bytes as one single `enqueue()`,
 * then re-fragments the same bytes at randomized offsets and asserts the
 * decoded output is byte-for-byte identical regardless of how the network
 * happened to fragment it.
 *
 * This runs entirely on local CPU against committed fixture files — no
 * network access, unlike `scripts/record-fixtures.ts`.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { collectStreamChunks } from '../../stream/chunk-decoder.js';
import { loadFixture } from '../contract/helpers.js';

const FIXTURES: Array<[provider: string, scenario: string]> = [
  ['openai', 'text-only'],
  ['openai', 'parallel-tool-calls'],
  ['openai', 'multi-choice-n2'],
  ['anthropic', 'parallel-tool-use'],
  ['anthropic', 'extended-thinking'],
  ['gemini', 'parallel-function-calls'],
  ['gemini', 'multi-candidate'],
];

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

describe('SSE chunk-boundary fuzzing (real fixture bytes)', () => {
  for (const [provider, scenario] of FIXTURES) {
    it(`${provider}/${scenario}: decoded output is independent of network fragmentation`, async () => {
      const bytes = loadFixture(provider, scenario);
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

    it(`${provider}/${scenario}: survives one-byte-at-a-time fragmentation`, async () => {
      const bytes = loadFixture(provider, scenario);
      const groundTruth = await collectStreamChunks(streamFromFragments(bytes, []));
      const everyByte = Array.from({ length: bytes.length - 1 }, (_, i) => i + 1);
      const fragmented = await collectStreamChunks(streamFromFragments(bytes, everyByte));
      expect(fragmented).toEqual(groundTruth);
    });

    it(`${provider}/${scenario}: survives a split exactly on the blank-line event terminator`, async () => {
      const bytes = loadFixture(provider, scenario);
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
