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

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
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

  const baseOptions = {
    api: 'https://api.example.com/chat',
    messages: [{ id: '1', role: 'user' as const, content: 'Hello' }],
  };

  it.each([
    ['topP', { topP: 0.9 }],
    ['stop', { stop: ['\n'] }],
    ['presencePenalty', { presencePenalty: 0.5 }],
    ['frequencyPenalty', { frequencyPenalty: 0.5 }],
    ['seed', { seed: 42 }],
    ['responseFormat', { responseFormat: { type: 'json_object' as const } }],
    ['toolChoice', { toolChoice: 'required' as const }],
  ])('generates a different key when %s differs (regression)', (_name, override) => {
    // Regression test: requests differing only in one of these generation
    // parameters previously collided on the same dedup key, meaning one
    // caller could silently receive a stream generated with another
    // caller's sampling configuration.
    const a = defaultDedupKey(baseOptions);
    const b = defaultDedupKey({ ...baseOptions, ...override });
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

  it('delivers chunks to a joiner incrementally, not batched at the end', async () => {
    const gate1 = createDeferred();
    const gate2 = createDeferred();

    async function* factory(): AsyncGenerator<StreamChunk> {
      yield textChunk('first');
      await gate1.promise;
      yield textChunk('second');
      await gate2.promise;
      yield finishChunk();
    }

    const key = 'incremental';
    const joinerChunks: StreamChunk[] = [];

    const producerDone = (async () => {
      for await (const _ of dedup.deduplicate(key, factory)) {
        /* noop */
      }
    })();

    // Let the producer emit the first chunk and buffer it before the joiner starts.
    await flush();

    const joinerDone = (async () => {
      for await (const chunk of dedup.deduplicate(key, factory)) {
        joinerChunks.push(chunk);
      }
    })();

    // The joiner should already have the buffered "first" chunk even though the
    // producer is still paused on gate1 (stream has not finished).
    await flush();
    expect(joinerChunks.some((c) => c.type === 'text-delta' && c.textDelta === 'first')).toBe(true);
    expect(joinerChunks.some((c) => c.type === 'text-delta' && c.textDelta === 'second')).toBe(
      false,
    );

    // Release the second chunk without finishing the stream — the joiner must
    // receive it right away, not wait until the whole stream completes.
    gate1.resolve();
    await flush();
    expect(joinerChunks.some((c) => c.type === 'text-delta' && c.textDelta === 'second')).toBe(
      true,
    );
    expect(joinerChunks.some((c) => c.type === 'finish')).toBe(false);

    gate2.resolve();
    await Promise.all([producerDone, joinerDone]);
    expect(joinerChunks.some((c) => c.type === 'finish')).toBe(true);
  });

  it('tracks cache size', () => {
    expect(dedup.size).toBe(0);
  });

  it('clear empties the cache', () => {
    dedup.clear();
    expect(dedup.size).toBe(0);
  });
});
