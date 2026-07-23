/**
 * Contract tests: replay recorded (or hand-crafted, pending-live-verification
 * — see each fixture's .meta.json) OpenAI SSE bytes through the real
 * `readStreamChunks` pipeline and snapshot the result.
 *
 * This is what catches provider wire-format drift: re-run
 * `pnpm fixtures:record openai` periodically, and if the resulting
 * `StreamChunk[]` shape changes, the snapshot diff makes it visible instead
 * of silently breaking. No network access happens here — everything reads
 * from committed fixture files.
 */

import { describe, expect, it } from 'vitest';
import { collectStreamChunks } from '../../stream/chunk-decoder.js';
import { bytesToStream, loadFixture } from './helpers.js';

describe('OpenAI contract', () => {
  it('decodes text-only.raw.sse', async () => {
    const chunks = await collectStreamChunks(bytesToStream(loadFixture('openai', 'text-only')));
    expect(chunks).toMatchSnapshot();
  });

  it('decodes parallel-tool-calls.raw.sse', async () => {
    const chunks = await collectStreamChunks(
      bytesToStream(loadFixture('openai', 'parallel-tool-calls')),
    );
    expect(chunks).toMatchSnapshot();

    const toolCalls = chunks.filter((c) => c.type === 'tool-call');
    expect(toolCalls).toHaveLength(2);
  });

  it('decodes multi-choice-n2.raw.sse', async () => {
    const chunks = await collectStreamChunks(
      bytesToStream(loadFixture('openai', 'multi-choice-n2')),
    );
    expect(chunks).toMatchSnapshot();

    // 3, not 2: real OpenAI streams send an explicit finish_reason chunk per
    // choice AND a trailing [DONE] sentinel, which this adapter treats as a
    // third, redundant, index-less finish signal. That's a real but minor
    // pre-existing quirk this fixture surfaced — out of scope for this
    // milestone (not one of the catalogued gaps), noted rather than fixed.
    const finishes = chunks.filter((c) => c.type === 'finish');
    expect(finishes).toHaveLength(3);
  });
});
