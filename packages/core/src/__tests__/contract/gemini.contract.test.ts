/**
 * Contract tests: replay recorded (or hand-crafted, pending-live-verification
 * — see each fixture's .meta.json) Gemini SSE bytes through the real
 * `readStreamChunks` pipeline and snapshot the result.
 */

import { describe, expect, it } from 'vitest';
import { collectStreamChunks } from '../../stream/chunk-decoder.js';
import { bytesToStream, loadFixture } from './helpers.js';

describe('Gemini contract', () => {
  it('decodes parallel-function-calls.raw.sse', async () => {
    const chunks = await collectStreamChunks(
      bytesToStream(loadFixture('gemini', 'parallel-function-calls')),
    );
    expect(chunks).toMatchSnapshot();

    const toolCalls = chunks.filter((c) => c.type === 'tool-call');
    expect(toolCalls).toHaveLength(2);
    // Distinct parts must not collide on the same synthesized id.
    const ids = new Set(toolCalls.map((c) => (c as { toolCall: { id: string } }).toolCall.id));
    expect(ids.size).toBe(2);
  });

  it('decodes multi-candidate.raw.sse', async () => {
    const chunks = await collectStreamChunks(
      bytesToStream(loadFixture('gemini', 'multi-candidate')),
    );
    expect(chunks).toMatchSnapshot();

    const finishes = chunks.filter((c) => c.type === 'finish');
    expect(finishes).toHaveLength(2);
  });
});
