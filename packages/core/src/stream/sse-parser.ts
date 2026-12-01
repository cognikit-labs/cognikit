/**
 * Low-level Server-Sent Events (SSE) parser.
 *
 * Consumes a ReadableStream of bytes (from `fetch().body`) and yields
 * parsed SSE events. Handles partial lines across chunk boundaries,
 * multi-line data fields, comments, and stream termination.
 *
 * Supports optional AbortSignal for cancelling mid-stream.
 *
 * This parser is protocol-level — it knows nothing about CogniKit's
 * StreamChunk types. That mapping is done by the chunk decoder layer.
 */

/**
 * A single parsed SSE event.
 *
 * SSE events can have up to three fields:
 * - `event`: the event type (e.g., "message", "error", "done")
 * - `data`: the event payload (JSON string or plain text)
 * - `id`: optional event ID for reconnection
 */
export interface SSEEvent {
  /** The event type field (empty string = default "message" type). */
  event: string;
  /** The accumulated data field(s), joined with newlines. */
  data: string;
  /** Optional event ID (used for `Last-Event-Id` reconnection). */
  id?: string;
}

/**
 * Internal state for the line-by-line SSE parser.
 *
 * SSE is a line-based protocol:
 * - Lines starting with ":" are comments (ignored).
 * - Lines formatted as `field: value` set event fields.
 * - An empty line (just `\n`) dispatches the accumulated event.
 * - A field name followed by ": " or ":" sets that field's value.
 */
interface ParserState {
  /** Accumulated data lines (joined with \n when dispatched). */
  dataBuffer: string[];
  /** Current event type. */
  eventType: string;
  /** Current event ID. */
  lastEventId?: string;
  /** Remaining partial line from the previous chunk. */
  partialLine: string;
  /**
   * A single decoder reused across every chunk in this stream, run in
   * streaming mode. A multi-byte UTF-8 character (e.g. an accented letter,
   * emoji, or CJK character) can be split across a network read boundary —
   * decoding each chunk with a fresh `TextDecoder` would corrupt that
   * character into replacement bytes instead of buffering the incomplete
   * sequence until the rest arrives.
   */
  decoder: TextDecoder;
}

/**
 * Creates the initial parser state.
 */
function createParserState(): ParserState {
  return {
    dataBuffer: [],
    eventType: '',
    partialLine: '',
    decoder: new TextDecoder(),
  };
}

/**
 * Dispatch an accumulated event, resetting internal buffers.
 *
 * Returns `null` if no event data has been accumulated (e.g., comment-only).
 */
function dispatchEvent(state: ParserState): SSEEvent | null {
  const data = state.dataBuffer.join('\n');
  const hadData = state.dataBuffer.length > 0;
  state.dataBuffer = [];

  // Skip empty events (comment-only or keepalive)
  // Note: we check `hadData` (not `!data`) because `data` can be an
  // empty string (valid per SSE spec for "data\n\n").
  if (!hadData && !state.eventType) {
    return null;
  }

  const event: SSEEvent = {
    event: state.eventType,
    data,
    id: state.lastEventId,
  };

  // Reset mutable fields for the next event
  state.eventType = '';

  return event;
}

/**
 * Parse a single SSE field line (`field: value` or `field:value`).
 */
function parseFieldLine(line: string, state: ParserState): void {
  const colonIndex = line.indexOf(':');

  // No colon in line — per SSE spec, the entire line is the field name
  // and the value is the empty string (e.g., "data\n\n" dispatches with data="")
  if (colonIndex === -1) {
    if (line === 'data') {
      state.dataBuffer.push('');
    } else if (line === 'event') {
      state.eventType = '';
    }
    return;
  }

  const field = line.slice(0, colonIndex);
  // Value starts after colon; if followed by space, skip it (SSE spec §2)
  let value = line.slice(colonIndex + 1);
  if (value.startsWith(' ')) {
    value = value.slice(1);
  }

  switch (field) {
    case 'event':
      state.eventType = value;
      break;
    case 'data':
      state.dataBuffer.push(value);
      break;
    case 'id':
      // Only update ID if the value doesn't contain a null byte
      if (!value.includes('\0')) {
        state.lastEventId = value;
      }
      break;
    case 'retry':
      // Retry is a client concern — we could expose it but it's
      // not needed for parsing. Intentionally ignored.
      break;
    default:
      // Unknown fields are ignored per the SSE spec
      break;
  }
}

/**
 * Process a chunk of already-decoded text, yielding any completed SSE events.
 *
 * This function handles the core complexity of SSE parsing:
 * 1. Splitting the text into lines (respecting CR, LF, and CRLF line endings)
 * 2. Reassembling partial lines that span chunk boundaries
 * 3. Dispatching events when an empty line is encountered
 *
 * Shared by `processChunk` (incremental chunks) and the final flush
 * (leftover bytes the decoder was buffering when the stream ended).
 *
 * @param text - Decoded text for this slice of the stream
 * @param state - Mutable parser state (carried across chunks)
 * @yields Completed SSE events
 */
function* processText(text: string, state: ParserState): Generator<SSEEvent> {
  const lines = text.split('\n');

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Prepend any partial line from the previous chunk
    if (state.partialLine) {
      line = state.partialLine + line;
      state.partialLine = '';
    }

    // Handle CR (\r) at end of line
    if (line.endsWith('\r')) {
      line = line.slice(0, -1);
    }

    // The last segment produced by `text.split('\n')` is always pending,
    // whether or not this chunk happened to end with a newline:
    // - If it doesn't end with '\n', this segment is an obviously partial
    //   line (more characters for it may arrive in the next chunk).
    // - If it DOES end with '\n', this segment is always the empty string
    //   — but we still can't treat that as a genuine blank-line event
    //   separator yet, because we don't yet know whether the *next* byte
    //   continues this now-empty line with real content or is itself a
    //   '\n' (which would make this a true blank line). Dispatching here
    //   unconditionally previously caused a multi-field event (like
    //   Anthropic's `event:`+`data:` pair) to be split into two separate,
    //   wrongly-attributed events whenever a chunk boundary happened to
    //   land exactly on the newline between two of its fields.
    const isLastLine = i === lines.length - 1;
    if (isLastLine) {
      state.partialLine = line;
      continue;
    }

    // Empty line → dispatch event
    if (line === '') {
      const event = dispatchEvent(state);
      if (event) {
        yield event;
      }
      continue;
    }

    // Comment line → ignore
    if (line.startsWith(':')) {
      continue;
    }

    // Parse the field line
    parseFieldLine(line, state);
  }
}

/**
 * Decode a chunk of raw bytes (in streaming mode, via the persisted
 * per-stream decoder) and process the resulting text.
 *
 * @param chunk - Raw bytes from the stream
 * @param state - Mutable parser state (carried across chunks)
 * @yields Completed SSE events
 */
function* processChunk(chunk: Uint8Array, state: ParserState): Generator<SSEEvent> {
  const text = state.decoder.decode(chunk, { stream: true });
  yield* processText(text, state);
}

/**
 * Flush any remaining partial data after the stream ends.
 *
 * This handles two cases:
 * 1. The decoder was buffering an incomplete multi-byte UTF-8 sequence
 *    when the stream ended (a genuine truncation, not a chunk-boundary
 *    artifact) — flushing it now decodes whatever bytes remain.
 * 2. The last event is not terminated by a blank line (some servers omit
 *    the final blank line).
 */
function* flushRemaining(state: ParserState): Generator<SSEEvent> {
  const finalText = state.decoder.decode();
  if (finalText) {
    yield* processText(finalText, state);
  }
  if (state.partialLine) {
    parseFieldLine(state.partialLine, state);
    state.partialLine = '';
  }
  const event = dispatchEvent(state);
  if (event) {
    yield event;
  }
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('The operation was aborted', 'AbortError');
}

/**
 * One promise that rejects when `signal` aborts, shared by every read of a
 * stream. Registering a fresh listener per read (the old approach) left one
 * `abort` listener behind for every network chunk until the signal fired —
 * thousands on a long response, and a leak for long-lived signals.
 * `dispose()` removes the single listener when the stream is done.
 */
function createAbortWatcher(signal: AbortSignal): {
  promise: Promise<never>;
  dispose: () => void;
} {
  let onAbort: (() => void) | undefined;
  const promise = new Promise<never>((_, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    onAbort = () => reject(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  // Nobody may be awaiting it when the abort fires; don't report that as unhandled.
  promise.catch(() => {});
  return {
    promise,
    dispose: () => {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Parse a ReadableStream of raw bytes into a sequence of SSE events.
 *
 * This is the primary public API. It creates a `ReadableStream` reader,
 * processes chunks through the line-based parser, and yields completed
 * SSE events. Handles all edge cases:
 * - Partial lines spanning chunk boundaries
 * - CR, LF, and CRLF line endings
 * - Comment lines (keepalive pings)
 * - Multi-line data fields
 * - Events without a trailing blank line
 * - Mid-stream cancellation via AbortSignal
 *
 * @param stream - The body of a fetch Response (ReadableStream<Uint8Array>)
 * @param signal - Optional AbortSignal for cancelling the stream
 * @yields Parsed SSE events in order
 *
 * @example
 * ```ts
 * const controller = new AbortController();
 * const response = await fetch('https://api.example.com/chat', { ... });
 * for await (const event of parseSSEStream(response.body!, controller.signal)) {
 *   console.log(event.event, event.data);
 * }
 * ```
 */
export async function* parseSSEStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<SSEEvent> {
  const reader = stream.getReader();
  const state = createParserState();
  const abort = signal ? createAbortWatcher(signal) : undefined;
  let finished = false;

  try {
    while (true) {
      let readResult: ReadableStreamReadResult<Uint8Array>;
      if (abort) {
        const readPromise = reader.read();
        // If abort wins the race, the pending read rejects once the reader
        // is cancelled below — suppress that to avoid an unhandled rejection.
        readPromise.catch(() => {});
        readResult = await Promise.race([readPromise, abort.promise]);
      } else {
        readResult = await reader.read();
      }
      if (readResult.done) {
        finished = true;
        yield* flushRemaining(state);
        break;
      }
      yield* processChunk(readResult.value, state);
    }
  } finally {
    abort?.dispose();
    // Stopped before the end (abort, error, or the consumer broke out of the
    // loop): cancel the body so the connection closes and the server stops
    // generating. Only releasing the lock would leave it streaming.
    if (!finished) {
      await reader.cancel().catch(() => {});
    }
    try {
      reader.releaseLock();
    } catch {
      // Reader may be in an invalid state during abort
    }
  }
}
