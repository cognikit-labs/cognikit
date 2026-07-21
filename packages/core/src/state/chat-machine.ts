/**
 * Chat lifecycle state machine.
 *
 * Tracks the state of a chat conversation request through its full lifecycle:
 * idle → connecting → streaming → done | error | aborted.
 *
 * Built with XState v5 for type-safe, predictable state transitions.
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
          }),
        },
        RESET: {
          actions: assign({
            messages: [],
            error: null,
            streamBuffer: '',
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

      if (chunk.type === 'text-delta') {
        return { streamBuffer: context.streamBuffer + chunk.textDelta };
      }
      if (chunk.type === 'finish') {
        return { usage: chunk.usage };
      }
      return {};
    }),
  },
});
