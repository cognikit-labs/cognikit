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
}

/**
 * Creates the initial parser state.
 */
function createParserState(): ParserState {
  return {
    dataBuffer: [],
    eventType: '',
    partialLine: '',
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
 * Process a chunk of raw bytes, yielding any completed SSE events.
 *
 * This function handles the core complexity of SSE parsing:
 * 1. Splitting bytes into lines (respecting CR, LF, and CRLF line endings)
 * 2. Reassembling partial lines that span chunk boundaries
 * 3. Dispatching events when an empty line is encountered
 *
 * @param chunk - Raw bytes from the stream
 * @param state - Mutable parser state (carried across chunks)
 * @yields Completed SSE events
 */
function* processChunk(chunk: Uint8Array, state: ParserState): Generator<SSEEvent> {
  const text = new TextDecoder().decode(chunk);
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

    // Last line in the chunk might be partial (not terminated by \n)
    // We detect this by checking if we're on the last element and
    // the original text didn't end with \n
    const isLastLine = i === lines.length - 1;
    const textEndsWithNewline = text.endsWith('\n');

    if (isLastLine && !textEndsWithNewline) {
      // Save this line — it will be prepended to the next chunk
      state.partialLine = line;
      continue;
    }

    // Parse the field line
    parseFieldLine(line, state);
  }
}

/**
 * Flush any remaining partial data after the stream ends.
 *
 * This handles the case where the last event is not terminated
 * by a blank line (some servers omit the final blank line).
 */
function* flushRemaining(state: ParserState): Generator<SSEEvent> {
  if (state.partialLine) {
    parseFieldLine(state.partialLine, state);
    state.partialLine = '';
  }
  const event = dispatchEvent(state);
  if (event) {
    yield event;
  }
}

/**
 * Race a read promise against an AbortSignal.
 * When the signal fires first, the reader is cancelled and an error is thrown.
 */
async function raceReadResult(
  readPromise: Promise<ReadableStreamReadResult<Uint8Array>>,
  signal: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  const abortPromise = new Promise<never>((_, reject) => {
    if (signal.aborted) {
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new DOMException('The operation was aborted', 'AbortError'),
      );
      return;
    }
    const onAbort = () => {
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new DOMException('The operation was aborted', 'AbortError'),
      );
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

  const result = await Promise.race([readPromise, abortPromise]);
  return result as ReadableStreamReadResult<Uint8Array>;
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

  try {
    while (true) {
      if (signal) {
        const readPromise = reader.read();
        const readResult = await raceReadResult(readPromise, signal);
        // If the race was won by abort, suppress the pending read promise
        // rejection (which happens when releaseLock is called) to avoid
        // unhandled promise rejection.
        readPromise.catch(() => {});
        if (readResult.done) {
          yield* flushRemaining(state);
          break;
        }
        yield* processChunk(readResult.value, state);
      } else {
        const { done, value } = await reader.read();
        if (done) {
          yield* flushRemaining(state);
          break;
        }
        yield* processChunk(value, state);
      }
    }
  } finally {
    // Ensure the reader is released even on early termination
    try {
      reader.releaseLock();
    } catch {
      // Reader may be in an invalid state during abort
    }
  }
}
