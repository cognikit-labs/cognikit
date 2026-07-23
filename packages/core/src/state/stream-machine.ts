/**
 * Streaming lifecycle state machine.
 *
 * A lightweight machine tracking the raw streaming connection lifecycle:
 * idle → connecting → streaming → done | error | aborted.
 *
 * Same intent as `chatMachine` (see `./chat-machine.ts`): a state store for
 * framework bindings that need lifecycle state, driven by dispatching events
 * while iterating `streamChat()`. It does not replace or synchronize with
 * `runChat()`'s internal, non-framework accumulation.
 */

import { assign, createMachine } from 'xstate';

export interface StreamMachineContext {
  streamId: string | null;
  error: string | null;
  chunkCount: number;
}

export type StreamMachineEvent =
  | { type: 'START'; streamId: string }
  | { type: 'CHUNK' }
  | { type: 'COMPLETE' }
  | { type: 'ERROR'; error: string }
  | { type: 'ABORT' }
  | { type: 'RESET' };

export const streamMachine = createMachine({
  types: {} as {
    context: StreamMachineContext;
    events: StreamMachineEvent;
  },
  id: 'stream',
  initial: 'idle',
  context: {
    streamId: null,
    error: null,
    chunkCount: 0,
  },
  states: {
    idle: {
      on: {
        START: {
          target: 'connecting',
          actions: assign({
            streamId: ({ event }) => event.streamId,
            error: null,
            chunkCount: 0,
          }),
        },
      },
    },

    connecting: {
      on: {
        CHUNK: {
          target: 'streaming',
          actions: assign({ chunkCount: ({ context }) => context.chunkCount + 1 }),
        },
        ERROR: {
          target: 'error',
          actions: assign({ error: ({ event }) => event.error }),
        },
        COMPLETE: { target: 'done' },
        ABORT: { target: 'aborted' },
      },
    },

    streaming: {
      on: {
        CHUNK: {
          target: 'streaming',
          actions: assign({ chunkCount: ({ context }) => context.chunkCount + 1 }),
        },
        COMPLETE: { target: 'done' },
        ERROR: {
          target: 'error',
          actions: assign({ error: ({ event }) => event.error }),
        },
        ABORT: { target: 'aborted' },
      },
    },

    done: {
      on: {
        RESET: {
          target: 'idle',
          actions: assign({ streamId: null, error: null, chunkCount: 0 }),
        },
      },
    },

    error: {
      on: {
        RESET: {
          target: 'idle',
          actions: assign({ streamId: null, error: null, chunkCount: 0 }),
        },
      },
    },

    aborted: {
      on: {
        RESET: {
          target: 'idle',
          actions: assign({ streamId: null, error: null, chunkCount: 0 }),
        },
      },
    },
  },
});
