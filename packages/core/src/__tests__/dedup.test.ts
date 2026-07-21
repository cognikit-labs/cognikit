import { beforeEach, describe, expect, it } from 'vitest';
import { createDedupCache, defaultDedupKey } from '../dedup.js';
import type { FinishChunk, StreamChunk, TextDeltaChunk } from '../types.js';

function textChunk(text: string): TextDeltaChunk {
  return { type: 'text-delta', textDelta: text };
}

function finishChunk(): FinishChunk {
  return { type: 'finish', finishReason: 'stop' };
}

async function* mockStream(...chunks: StreamChunk[]): AsyncGenerator<StreamChunk> {
  for (const chunk of chunks) {
    yield chunk;
  }
}

describe('defaultDedupKey', () => {
  it('generates same key for identical options', () => {
    const opts1 = {
      api: 'https://api.example.com/chat',
      model: 'gpt-4o',
      messages: [{ id: '1', role: 'user' as const, content: 'Hello' }],
    };
    const opts2 = { ...opts1 };
    expect(defaultDedupKey(opts1)).toBe(defaultDedupKey(opts2));
  });

  it('generates different keys for different messages', () => {
    const a = defaultDedupKey({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user' as const, content: 'A' }],
    });
    const b = defaultDedupKey({
      api: 'https://api.example.com/chat',
      messages: [{ id: '1', role: 'user' as const, content: 'B' }],
    });
    expect(a).not.toBe(b);
  });
});

describe('createDedupCache', () => {
  let dedup: ReturnType<typeof createDedupCache>;

  beforeEach(() => {
    dedup = createDedupCache();
  });

  it('deduplicates concurrent identical requests', async () => {
    let factoryCalls = 0;

    const factory = () => {
      factoryCalls++;
      return mockStream(textChunk('shared'), finishChunk());
    };

    // Run two concurrent streams
    const results1: StreamChunk[] = [];
    const results2: StreamChunk[] = [];

    const key = 'test-key';

    await Promise.all([
      (async () => {
        for await (const chunk of dedup.deduplicate(key, factory)) {
          results1.push(chunk);
        }
      })(),
      (async () => {
        for await (const chunk of dedup.deduplicate(key, factory)) {
          results2.push(chunk);
        }
      })(),
    ]);

    // Factory should only be called once
    expect(factoryCalls).toBe(1);
    // Both should get the same chunks
    expect(results1.length).toBe(2);
    expect(results2.length).toBe(2);
  });

  it('different keys create separate requests', async () => {
    let calls = 0;
    const factory = () => {
      calls++;
      return mockStream(textChunk('data'), finishChunk());
    };

    await Promise.all([
      (async () => {
        for await (const _ of dedup.deduplicate('key-a', factory)) {
          /* noop */
        }
      })(),
      (async () => {
        for await (const _ of dedup.deduplicate('key-b', factory)) {
          /* noop */
        }
      })(),
    ]);

    expect(calls).toBe(2);
  });

  it('new request after cache cleared creates fresh stream', async () => {
    let calls = 0;
    const factory = () => {
      calls++;
      return mockStream(textChunk('data'), finishChunk());
    };

    // First request
    for await (const _ of dedup.deduplicate('key', factory)) {
      /* noop */
    }
    expect(calls).toBe(1);

    // Second request (cache should be cleaned up)
    for await (const _ of dedup.deduplicate('key', factory)) {
      /* noop */
    }
    expect(calls).toBe(2);
  });

  it('tracks cache size', () => {
    expect(dedup.size).toBe(0);
  });

  it('clear empties the cache', () => {
    dedup.clear();
    expect(dedup.size).toBe(0);
  });
});
