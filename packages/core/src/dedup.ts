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
  const parts: string[] = [
    options.api,
    options.model ?? '',
    options.system ?? '',
    String(options.temperature ?? ''),
    JSON.stringify(options.messages.map((m) => ({ role: m.role, content: m.content }))),
  ];
  return parts.join('::');
}

// ---------------------------------------------------------------------------
// Dedup cache
// ---------------------------------------------------------------------------

interface CacheEntry {
  /** Buffered chunks from the first consumer (populated as they arrive). */
  chunks: StreamChunk[];
  /** Resolved when the stream ends (success or error). */
  done: Promise<void>;
  /** Number of active consumers. */
  refs: number;
  /** Resolve function for the `done` promise. */
  resolveDone: () => void;
}

export function createDedupCache() {
  const cache = new Map<string, CacheEntry>();

  async function* deduplicate(
    key: string,
    factory: () => AsyncGenerator<StreamChunk>,
  ): AsyncGenerator<StreamChunk> {
    const existing = cache.get(key);

    if (existing) {
      // Reuse in-flight stream — read from buffered chunks
      existing.refs++;
      let idx = 0;
      try {
        while (true) {
          // Wait for new chunks if we've caught up
          if (idx >= existing.chunks.length) {
            await existing.done;
            // After stream ends, yield remaining chunks
            while (idx < existing.chunks.length) {
              yield existing.chunks[idx++];
            }
            return;
          }
          yield existing.chunks[idx++];
        }
      } finally {
        existing.refs--;
        if (existing.refs <= 0) {
          cache.delete(key);
        }
      }
      // eslint-disable-next-line no-unreachable
      return;
    }

    // First consumer — create the stream and buffer chunks
    let resolveFn: () => void = () => {};
    const donePromise = new Promise<void>((resolve) => {
      resolveFn = resolve;
    });
    const entry: CacheEntry = {
      chunks: [],
      refs: 1,
      done: donePromise,
      resolveDone: () => resolveFn(),
    };
    cache.set(key, entry);

    try {
      const gen = factory();
      for await (const chunk of gen) {
        entry.chunks.push(chunk);
        yield chunk;
      }
    } finally {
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
