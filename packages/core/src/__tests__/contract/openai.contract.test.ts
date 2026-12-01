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

    // One finish per choice. The trailing [DONE] sentinel is dropped once a
    // real finish was seen — it used to surface as a third, index-less
    // 'stop' finish that overwrote the real finish reason (regression).
    const finishes = chunks.filter((c) => c.type === 'finish');
    expect(finishes).toHaveLength(2);
  });
});
