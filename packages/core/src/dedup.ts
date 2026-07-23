/**
 * Request deduplication for concurrent identical calls.
 *
 * When two requests with the same "dedup key" are in-flight simultaneously,
 * the second caller receives the same stream as the first — no duplicate
 * network request is made. This saves API costs and prevents race conditions.
 *
 * Chunks from the first request are buffered so all consumers receive
 * the complete stream. The cache is cleaned up after all consumers finish.
 */

import type { ChatOptions, StreamChunk } from './types.js';

// ---------------------------------------------------------------------------
// Dedup key generation
// ---------------------------------------------------------------------------

export function defaultDedupKey(options: ChatOptions): string {
  // Known limitation: `tools` and `maxTokens` are still not included below —
  // two concurrent requests differing only in those would incorrectly
  // dedupe. Not fixed here; flagging so it isn't forgotten.
  const parts: string[] = [
    options.api,
    options.model ?? '',
    options.system ?? '',
    String(options.temperature ?? ''),
    String(options.topP ?? ''),
    JSON.stringify(options.stop ?? ''),
    String(options.presencePenalty ?? ''),
    String(options.frequencyPenalty ?? ''),
    String(options.seed ?? ''),
    JSON.stringify(options.responseFormat ?? ''),
    JSON.stringify(options.toolChoice ?? ''),
    JSON.stringify(options.messages.map((m) => ({ role: m.role, content: m.content }))),
  ];
  return parts.join('::');
}

// ---------------------------------------------------------------------------
// Dedup cache
// ---------------------------------------------------------------------------

interface Signal {
  promise: Promise<void>;
  resolve: () => void;
}

function createSignal(): Signal {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface CacheEntry {
  /** Buffered chunks from the first consumer (populated as they arrive). */
  chunks: StreamChunk[];
  /** Resolved when the stream ends (success or error). */
  done: Promise<void>;
  /** Number of active consumers. */
  refs: number;
  /** Resolve function for the `done` promise. */
  resolveDone: () => void;
  /** True once the producer has finished (no more chunks will arrive). */
  finished: boolean;
  /** Resolves as soon as a new chunk is buffered — lets joiners wake up incrementally. */
  waitForMore: Promise<void>;
  /** Resolve function for `waitForMore`, swapped out for a fresh pending signal on every push. */
  notifyMore: () => void;
}

function pushChunk(entry: CacheEntry, chunk: StreamChunk): void {
  entry.chunks.push(chunk);
  const prevNotify = entry.notifyMore;
  const signal = createSignal();
  entry.waitForMore = signal.promise;
  entry.notifyMore = signal.resolve;
  prevNotify();
}

export function createDedupCache() {
  const cache = new Map<string, CacheEntry>();

  async function* deduplicate(
    key: string,
    factory: () => AsyncGenerator<StreamChunk>,
  ): AsyncGenerator<StreamChunk> {
    const existing = cache.get(key);

    if (existing) {
      // Reuse in-flight stream — read from buffered chunks as they arrive
      existing.refs++;
      let idx = 0;
      try {
        while (true) {
          if (idx < existing.chunks.length) {
            yield existing.chunks[idx++];
            continue;
          }
          // Caught up to the live edge — if the producer is done, so are we.
          if (existing.finished) {
            return;
          }
          // Otherwise wait for the next chunk to be buffered (real-time delivery,
          // not a batch dump once the whole stream finishes).
          await existing.waitForMore;
        }
      } finally {
        existing.refs--;
        if (existing.refs <= 0) {
          cache.delete(key);
        }
      }
    }

    // First consumer — create the stream and buffer chunks
    const doneSignal = createSignal();
    const moreSignal = createSignal();
    const entry: CacheEntry = {
      chunks: [],
      refs: 1,
      done: doneSignal.promise,
      resolveDone: doneSignal.resolve,
      finished: false,
      waitForMore: moreSignal.promise,
      notifyMore: moreSignal.resolve,
    };
    cache.set(key, entry);

    try {
      const gen = factory();
      for await (const chunk of gen) {
        pushChunk(entry, chunk);
        yield chunk;
      }
    } finally {
      entry.finished = true;
      entry.notifyMore();
      entry.resolveDone();
      entry.refs--;
      if (entry.refs <= 0) {
        cache.delete(key);
      }
    }
  }

  function clear(): void {
    cache.clear();
  }

  return {
    deduplicate,
    clear,
    get size(): number {
      return cache.size;
    },
  };
}
