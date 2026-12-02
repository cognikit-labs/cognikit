import { describe, expect, it } from 'vitest';
import { parseSSEStream } from '../stream/sse-parser.js';
import type { SSEEvent } from '../stream/sse-parser.js';

/**
 * Helper: create a ReadableStream from a string.
 * Splits the string into chunks of `chunkSize` bytes to simulate
 * real network chunking behavior.
 */
function stringToStream(
  input: string,
  chunkSize = Number.POSITIVE_INFINITY,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(input);

  if (chunkSize >= bytes.length) {
    return new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  }

  // Split into multiple chunks
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + chunkSize, bytes.length);
      controller.enqueue(bytes.slice(offset, end));
      offset = end;
    },
  });
}

/** Collect all events from an async generator into an array. */
async function collectEvents(stream: ReadableStream<Uint8Array>): Promise<SSEEvent[]> {
  const events: SSEEvent[] = [];
  for await (const event of parseSSEStream(stream)) {
    events.push(event);
  }
  return events;
}

/** Split raw bytes into exactly two chunks at a specific byte offset. */
function twoChunkStream(bytes: Uint8Array, splitAt: number): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, splitAt));
      controller.enqueue(bytes.subarray(splitAt));
      controller.close();
    },
  });
}

// ---------------------------------------------------------------------------
// Basic event parsing
// ---------------------------------------------------------------------------

describe('parseSSEStream', () => {
  it('parses a single event with data', async () => {
    const stream = stringToStream('data: hello world\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('hello world');
    expect(events[0].event).toBe('');
  });

  it('parses multiple events', async () => {
    const stream = stringToStream('data: first\n\n' + 'data: second\n\n' + 'data: third\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(3);
    expect(events[0].data).toBe('first');
    expect(events[1].data).toBe('second');
    expect(events[2].data).toBe('third');
  });

  it('parses named events', async () => {
    const stream = stringToStream('event: text-delta\ndata: {"text":"hello"}\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].event).toBe('text-delta');
    // The event type should be consumed and reset after dispatch
  });

  it('parses events with IDs', async () => {
    const stream = stringToStream('id: 1\ndata: first\n\n' + 'id: 2\ndata: second\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(2);
    expect(events[0].id).toBe('1');
    expect(events[1].id).toBe('2');
  });

  it('handles multi-line data fields', async () => {
    const stream = stringToStream('data: line1\ndata: line2\ndata: line3\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('line1\nline2\nline3');
  });

  it('ignores comment lines (keepalive pings)', async () => {
    const stream = stringToStream(': keepalive\n\n' + 'data: actual\n\n' + ': another comment\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('actual');
  });
});

// ---------------------------------------------------------------------------
// Edge cases — chunking and partial lines
// ---------------------------------------------------------------------------

describe('parseSSEStream — partial lines across chunks', () => {
  it('reassembles a line split across two chunks', async () => {
    // Simulate network: "data: hello\n\n" split as "data: hel" + "lo\n\n"
    const stream = stringToStream('data: hello world\n\n', 8); // 8-byte chunks
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('hello world');
  });

  it('reassembles multiple lines across chunk boundaries', async () => {
    const input =
      'data: {"type":"text-delta","textDelta":"Hello"}\n\n' +
      'data: {"type":"text-delta","textDelta":" World"}\n\n';
    // Small chunks to force many boundaries
    const stream = stringToStream(input, 10);
    const events = await collectEvents(stream);

    expect(events).toHaveLength(2);
    expect(events[0].data).toBe('{"type":"text-delta","textDelta":"Hello"}');
    expect(events[1].data).toBe('{"type":"text-delta","textDelta":" World"}');
  });

  it('handles CRLF line endings', async () => {
    const stream = stringToStream('data: hello\r\n\r\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('hello');
  });

  it('reassembles a multi-byte UTF-8 character split across chunks (regression)', async () => {
    // "café" — é is a 2-byte UTF-8 sequence (0xC3 0xA9). Splitting between
    // those two bytes previously corrupted it into replacement characters,
    // because a fresh TextDecoder was created per chunk instead of one
    // persistent streaming decoder buffering incomplete sequences.
    const payload = 'data: café\n\n';
    const bytes = new TextEncoder().encode(payload);
    const cafeIndex = payload.indexOf('café');
    const splitAt = new TextEncoder().encode(payload.slice(0, cafeIndex + 3)).length + 1; // mid-é
    const events = await collectEvents(twoChunkStream(bytes, splitAt));

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('café');
  });

  it('reassembles a named event whose event: and data: lines are split across chunks (regression)', async () => {
    // Previously, if a chunk boundary landed exactly after the newline
    // ending the `event:` line, the parser would prematurely dispatch an
    // incomplete event (event type set, no data yet), then dispatch a
    // second, wrongly-attributed event for the data line — silently
    // splitting one real event into two broken ones.
    const input = 'event: content_block_start\ndata: {"foo":"bar"}\n\n';
    const bytes = new TextEncoder().encode(input);
    const splitAt = input.indexOf('\n') + 1; // right after "event: content_block_start\n"
    const events = await collectEvents(twoChunkStream(bytes, splitAt));

    expect(events).toHaveLength(1);
    expect(events[0].event).toBe('content_block_start');
    expect(events[0].data).toBe('{"foo":"bar"}');
  });

  it('reassembles a data field split exactly at its terminating newline', async () => {
    const input = 'data: hello\n\n';
    const bytes = new TextEncoder().encode(input);
    const splitAt = input.indexOf('\n') + 1; // right after "data: hello\n"
    const events = await collectEvents(twoChunkStream(bytes, splitAt));

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('hello');
  });
});

// ---------------------------------------------------------------------------
// Edge cases — near-empty and malformed
// ---------------------------------------------------------------------------

describe('parseSSEStream — malformed input', () => {
  it('yields nothing for empty stream', async () => {
    const stream = stringToStream('');
    const events = await collectEvents(stream);
    expect(events).toHaveLength(0);
  });

  it('yields nothing for comment-only stream', async () => {
    const stream = stringToStream(': comment 1\n: comment 2\n\n');
    const events = await collectEvents(stream);
    expect(events).toHaveLength(0);
  });

  it('handles event without trailing blank line', async () => {
    // Some servers omit the final \n\n
    const stream = stringToStream('data: final event');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('final event');
  });

  it('handles data field with leading space (SSE spec §2)', async () => {
    const stream = stringToStream('data: hello\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    // Leading space after colon should be stripped
    expect(events[0].data).toBe('hello');
  });

  it('handles field without value', async () => {
    const stream = stringToStream('data\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('');
  });
});

// ---------------------------------------------------------------------------
// Realistic CogniKit stream simulation
// ---------------------------------------------------------------------------

describe('parseSSEStream — realistic CogniKit stream', () => {
  it('parses a complete streaming chat response', async () => {
    const input =
      'data: {"type":"text-delta","textDelta":"Hello"}\n\n' +
      'data: {"type":"text-delta","textDelta":" world"}\n\n' +
      'data: {"type":"text-delta","textDelta":"!"}\n\n' +
      'data: {"type":"finish","finishReason":"stop","usage":{"promptTokens":10,"completionTokens":3,"totalTokens":13}}\n\n';

    const stream = stringToStream(input);
    const events = await collectEvents(stream);

    expect(events).toHaveLength(4);
    expect(events[0].data).toContain('"textDelta":"Hello"');
    expect(events[1].data).toContain('"textDelta":" world"');
    expect(events[2].data).toContain('"textDelta":"!"');
    expect(events[3].data).toContain('"type":"finish"');
    expect(events[3].data).toContain('"finishReason":"stop"');
  });
});

// ---------------------------------------------------------------------------
// AbortSignal support
// ---------------------------------------------------------------------------

function hangingStream(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode('data: {"type":"text-delta","textDelta":"Hello"}\n\n'),
      );
    },
  });
}

describe('parseSSEStream — abort', () => {
  it('throws when signal fires mid-stream', async () => {
    const controller = new AbortController();
    const stream = hangingStream();

    // Abort after a short delay while the stream is being consumed
    setTimeout(() => controller.abort(), 5);

    await expect(
      (async () => {
        for await (const _event of parseSSEStream(stream, controller.signal)) {
          // first chunk arrives, then signal fires on the next read
        }
      })(),
    ).rejects.toThrow();
  });

  it('throws immediately when signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const stream = hangingStream();

    await expect(
      (async () => {
        for await (const _event of parseSSEStream(stream, controller.signal)) {
          // should not reach here
        }
      })(),
    ).rejects.toThrow();
  });

  it('works normally when signal is not provided', async () => {
    const stream = stringToStream('data: hello\n\n');
    const events = await collectEvents(stream);

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('hello');
  });
});

describe('parseSSEStream — resource cleanup (regressions)', () => {
  function manyChunks(count: number): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    let i = 0;
    return new ReadableStream({
      pull(controller) {
        if (i++ < count) controller.enqueue(encoder.encode(`data: ${i}\n\n`));
        else controller.close();
      },
    });
  }

  it('registers one abort listener per stream, not one per read, and removes it', async () => {
    const controller = new AbortController();
    let added = 0;
    let removed = 0;
    const add = controller.signal.addEventListener.bind(controller.signal);
    const remove = controller.signal.removeEventListener.bind(controller.signal);
    controller.signal.addEventListener = ((...args: Parameters<typeof add>) => {
      added++;
      return add(...args);
    }) as typeof add;
    controller.signal.removeEventListener = ((...args: Parameters<typeof remove>) => {
      removed++;
      return remove(...args);
    }) as typeof remove;

    let events = 0;
    for await (const _ of parseSSEStream(manyChunks(200), controller.signal)) events++;

    expect(events).toBe(200);
    expect(added).toBe(1);
    expect(removed).toBe(1);
  });

  it('cancels the underlying stream when the consumer stops early', async () => {
    let cancelled = false;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(encoder.encode('data: x\n\n'));
      },
      cancel() {
        cancelled = true;
      },
    });

    for await (const _ of parseSSEStream(stream)) break;

    expect(cancelled).toBe(true);
  });

  it('cancels the underlying stream on abort', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => {}); // never produces data
      },
      cancel() {
        cancelled = true;
      },
    });
    const controller = new AbortController();
    const iterating = (async () => {
      for await (const _ of parseSSEStream(stream, controller.signal)) {
        // no events expected
      }
    })();
    controller.abort();

    await expect(iterating).rejects.toThrow();
    expect(cancelled).toBe(true);
  });
});
