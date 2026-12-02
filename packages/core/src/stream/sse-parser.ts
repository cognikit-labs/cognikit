/**
 * Server-Sent Events parser: bytes from `fetch().body` in, SSE events out.
 * It knows nothing about CogniKit chunks — the chunk decoder maps events to those.
 */

/** One parsed SSE event. */
export interface SSEEvent {
  /** The `event:` field; empty string for the default "message" type. */
  event: string;
  /** All `data:` lines of the event, joined with `\n`. */
  data: string;
  id?: string;
}

interface ParserState {
  /** `data:` lines of the event being built. */
  dataBuffer: string[];
  eventType: string;
  lastEventId?: string;
  /** The unfinished last line of the previous chunk. */
  partialLine: string;
  /**
   * One streaming decoder for the whole stream, so a multi-byte UTF-8
   * character split across two network reads decodes correctly.
   */
  decoder: TextDecoder;
}

function createParserState(): ParserState {
  return {
    dataBuffer: [],
    eventType: '',
    partialLine: '',
    decoder: new TextDecoder(),
  };
}

/** Emit the event built so far and reset; `null` if there is nothing to emit. */
function dispatchEvent(state: ParserState): SSEEvent | null {
  const data = state.dataBuffer.join('\n');
  // Check line count, not `data`: an event with a single empty `data:` line is valid.
  const hadData = state.dataBuffer.length > 0;
  state.dataBuffer = [];

  if (!hadData && !state.eventType) {
    return null;
  }

  const event: SSEEvent = {
    event: state.eventType,
    data,
    id: state.lastEventId,
  };

  state.eventType = '';

  return event;
}

/** Apply one `field: value` line to the event being built. */
function parseFieldLine(line: string, state: ParserState): void {
  const colonIndex = line.indexOf(':');

  // No colon: the whole line is the field name, with an empty value.
  if (colonIndex === -1) {
    if (line === 'data') {
      state.dataBuffer.push('');
    } else if (line === 'event') {
      state.eventType = '';
    }
    return;
  }

  const field = line.slice(0, colonIndex);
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
      if (!value.includes('\0')) {
        state.lastEventId = value;
      }
      break;
    case 'retry':
      break;
    default:
      // Unknown fields are ignored, per the spec.
      break;
  }
}

/** Split decoded text into lines and yield every event a blank line completes. */
function* processText(text: string, state: ParserState): Generator<SSEEvent> {
  const lines = text.split('\n');

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    if (state.partialLine) {
      line = state.partialLine + line;
      state.partialLine = '';
    }

    if (line.endsWith('\r')) {
      line = line.slice(0, -1);
    }

    // The last segment is always held back, even when empty: only the next
    // chunk tells us whether it is a real blank line (end of event) or the
    // start of the event's next field.
    const isLastLine = i === lines.length - 1;
    if (isLastLine) {
      state.partialLine = line;
      continue;
    }

    if (line === '') {
      const event = dispatchEvent(state);
      if (event) {
        yield event;
      }
      continue;
    }

    if (line.startsWith(':')) {
      continue;
    }

    parseFieldLine(line, state);
  }
}

function* processChunk(chunk: Uint8Array, state: ParserState): Generator<SSEEvent> {
  const text = state.decoder.decode(chunk, { stream: true });
  yield* processText(text, state);
}

/** At end of stream: flush the decoder and emit a last event that has no trailing blank line. */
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

/** A promise that rejects on abort. One listener per stream; `dispose()` removes it. */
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
  // The abort may fire while no read is waiting; don't report that as unhandled.
  promise.catch(() => {});
  return {
    promise,
    dispose: () => {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Parse a byte stream into SSE events.
 *
 * Handles lines split across reads, LF and CRLF line endings, comments,
 * multi-line `data:`, and a final event without a trailing blank line.
 * Aborting `signal` stops the stream and closes the connection.
 *
 * @example
 * ```ts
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
        // If abort wins, this read rejects when the reader is cancelled below.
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
    // Stopped early (abort, error, or the consumer stopped reading): cancel
    // the body so the connection closes and the server stops generating.
    if (!finished) {
      await reader.cancel().catch(() => {});
    }
    try {
      reader.releaseLock();
    } catch {
      // The reader may already be invalid after an abort.
    }
  }
}
