/**
 * Contract tests: replay recorded (or hand-crafted, pending-live-verification
 * — see each fixture's .meta.json) Anthropic SSE bytes through the real
 * `readStreamChunks` pipeline and snapshot the result.
 */

import { describe, expect, it } from 'vitest';
import { collectStreamChunks } from '../../stream/chunk-decoder.js';
import { bytesToStream, loadFixture } from './helpers.js';

describe('Anthropic contract', () => {
  it('decodes parallel-tool-use.raw.sse with correlated tool call ids', async () => {
    const chunks = await collectStreamChunks(
      bytesToStream(loadFixture('anthropic', 'parallel-tool-use')),
    );
    expect(chunks).toMatchSnapshot();

    const toolCalls = chunks.filter((c) => c.type === 'tool-call');
    expect(toolCalls).toHaveLength(2);
  });

  it('decodes extended-thinking.raw.sse', async () => {
    const chunks = await collectStreamChunks(
      bytesToStream(loadFixture('anthropic', 'extended-thinking')),
    );
    expect(chunks).toMatchSnapshot();

    const reasoning = chunks.filter((c) => c.type === 'reasoning-delta');
    expect(reasoning.length).toBeGreaterThan(0);
    expect(reasoning.some((c) => 'signature' in c && c.signature)).toBe(true);
  });
});
