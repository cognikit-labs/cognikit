/**
 * Request dedup: while a request is in flight, an identical one (same
 * `defaultDedupKey`) joins it instead of making another network call. The
 * first caller drives the stream; joiners replay its buffered chunks and
 * then follow it live. If the first caller stops reading, joiners' streams
 * end there too.
 */

import type { ChatOptions, StreamChunk } from './types.js';

export function defaultDedupKey(options: ChatOptions): string {
  // Known gap: `tools` and `maxTokens` are not part of the key.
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
  /** Chunks received so far. */
  chunks: StreamChunk[];
  done: Promise<void>;
  refs: number;
  resolveDone: () => void;
  /** No more chunks will arrive. */
  finished: boolean;
  /** Resolves when the next chunk is buffered. */
  waitForMore: Promise<void>;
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
      // Join the in-flight request.
      existing.refs++;
      let idx = 0;
      try {
        while (true) {
          if (idx < existing.chunks.length) {
            yield existing.chunks[idx++];
            continue;
          }
          if (existing.finished) {
            return;
          }
          await existing.waitForMore;
        }
      } finally {
        existing.refs--;
        if (existing.refs <= 0) {
          cache.delete(key);
        }
      }
    }

    // First caller: make the request and buffer what it yields.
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
