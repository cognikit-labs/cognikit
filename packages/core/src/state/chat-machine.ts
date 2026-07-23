/**
 * Chat lifecycle state machine.
 *
 * Tracks the state of a chat conversation request through its full lifecycle:
 * idle → connecting → streaming → done | error | aborted.
 *
 * Built with XState v5 for type-safe, predictable state transitions.
 *
 * This machine is the intended state store for framework bindings (e.g. a future
 * `@cognikit/react` `useChat` hook) that need full lifecycle state — loading,
 * error, and retry — beyond a single request/response. A consumer drives it by
 * dispatching `SEND`/`CHUNK`/`DONE`/`ERROR`/`ABORT` events while iterating
 * `streamChat()`.
 *
 * `runChat()` (see `../stream/pipeline.ts`) independently accumulates streamed
 * text in a local closure purely to build its own `ChatResponse` return value —
 * that is an implementation detail of its Promise-based, non-framework
 * convenience API, not a second copy of this machine's state. The two are
 * intentionally not unified: `runChat()` stays usable without depending on
 * `xstate`-driven state, and this machine stays the richer option for stateful
 * UI consumers. Don't try to merge them.
 */

import { assign, createMachine } from 'xstate';
import type { FinishChunk, Message, StreamChunk } from '../types.js';

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

/** The machine's extended state (data). */
export interface ChatMachineContext {
  /** Accumulated messages in the conversation. */
  messages: Message[];
  /** Error message if the request failed. */
  error: string | null;
  /** Accumulated text content from the current streaming response. */
  streamBuffer: string;
  /** Accumulated reasoning/thinking text from the current streaming response. */
  reasoningBuffer: string;
  /** Usage stats from the finish chunk. */
  usage: FinishChunk['usage'];
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Events the chat machine responds to. */
export type ChatMachineEvent =
  | { type: 'SEND'; messages: Message[] }
  | { type: 'CHUNK'; chunk: StreamChunk }
  | { type: 'DONE' }
  | { type: 'ERROR'; error: string }
  | { type: 'ABORT' }
  | { type: 'RETRY' }
  | { type: 'RESET' };

// ---------------------------------------------------------------------------
// Machine
// ---------------------------------------------------------------------------

/**
 * Chat state machine.
 *
 * ```
 *                ┌──────────┐
 *       ┌───────│   idle   │◄────RESET──────┐
 *       │       └────┬─────┘                │
 *       │       SEND │                      │
 *       │       ┌────▼──────┐               │
 *       │       │ connecting │              │
 *       │       └─┬──────┬──┘               │
 *       │  CONNECTED│     │ ERROR           │
 *       │    ┌──────▼──┐ ┌▼──────┐          │
 *       │    │streaming│ │ error │──RETRY───┘
 *       │    └─┬──┬──┬─┘ └───────┘
 *       │CHUNK │  │  │ ERROR
 *       │      │  │  └──────────┐
 *       │   ┌──▼──▼──┐      ┌──▼──────┐
 *       │   │  done  │      │ aborted │
 *       │   └────────┘      └─────────┘
 *       └──────────────────────────────────RESET
 * ```
 */
export const chatMachine = createMachine({
  types: {} as {
    context: ChatMachineContext;
    events: ChatMachineEvent;
  },
  id: 'chat',
  initial: 'idle',
  context: {
    messages: [],
    error: null,
    streamBuffer: '',
    reasoningBuffer: '',
    usage: undefined,
  },
  states: {
    /** Waiting for the user to send a message. */
    idle: {
      on: {
        SEND: {
          target: 'connecting',
          actions: assign({
            messages: ({ event }) => event.messages,
            error: null,
            streamBuffer: '',
            reasoningBuffer: '',
          }),
        },
        RESET: {
          actions: assign({
            messages: [],
            error: null,
            streamBuffer: '',
            reasoningBuffer: '',
            usage: undefined,
          }),
        },
      },
    },

    /** Request is in-flight, waiting for the first chunk. */
    connecting: {
      on: {
        CHUNK: {
          target: 'streaming',
          actions: 'addChunk',
        },
        ERROR: {
          target: 'error',
          actions: assign({ error: ({ event }) => event.error }),
        },
        DONE: {
          target: 'done',
        },
        ABORT: {
          target: 'aborted',
        },
      },
    },

    /** Receiving stream chunks from the model. */
    streaming: {
      on: {
        CHUNK: {
          target: 'streaming',
          actions: 'addChunk',
        },
        DONE: {
          target: 'done',
        },
        ERROR: {
          target: 'error',
          actions: assign({ error: ({ event }) => event.error }),
        },
        ABORT: {
          target: 'aborted',
        },
      },
    },

    /** Stream completed successfully. */
    done: {
      type: 'final',
      on: {
        RESET: {
          target: 'idle',
          actions: assign({
            messages: [],
            error: null,
            streamBuffer: '',
            reasoningBuffer: '',
            usage: undefined,
          }),
        },
      },
    },

    /** An error occurred. */
    error: {
      on: {
        RETRY: {
          target: 'connecting',
          actions: assign({ error: null }),
        },
        RESET: {
          target: 'idle',
          actions: assign({
            messages: [],
            error: null,
            streamBuffer: '',
            reasoningBuffer: '',
            usage: undefined,
          }),
        },
      },
    },

    /** The user cancelled the request. */
    aborted: {
      type: 'final',
      on: {
        RESET: {
          target: 'idle',
          actions: assign({
            messages: [],
            error: null,
            streamBuffer: '',
            reasoningBuffer: '',
            usage: undefined,
          }),
        },
      },
    },
  },
}).provide({
  actions: {
    addChunk: assign(({ context, event }) => {
      if (event.type !== 'CHUNK') return {};
      const chunk = event.chunk;

      // Known limitation (mirrors runChat(), see pipeline.ts): this
      // accumulates text-delta chunks regardless of `chunk.index`, so a
      // request with multiple completion choices/candidates (n > 1) will
      // interleave their text into one garbled streamBuffer. This machine
      // is a single-response state store; multi-candidate consumers should
      // read streamChat()'s raw, index-tagged chunks directly instead.
      if (chunk.type === 'text-delta') {
        return { streamBuffer: context.streamBuffer + chunk.textDelta };
      }
      if (chunk.type === 'reasoning-delta') {
        return { reasoningBuffer: context.reasoningBuffer + chunk.textDelta };
      }
      if (chunk.type === 'finish') {
        return { usage: chunk.usage };
      }
      return {};
    }),
  },
});
