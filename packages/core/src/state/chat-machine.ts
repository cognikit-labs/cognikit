/**
 * Chat state for UI bindings (the planned `useChat`): drive it by sending
 * `SEND`, then `CHUNK` for each chunk from `streamChat()`, then `DONE`,
 * `ERROR` or `ABORT`. `runChat()` doesn't use it — it's the simpler
 * promise API for non-UI code.
 */

import { assign, createMachine } from 'xstate';
import { generateId } from '../id.js';
import {
  accumulateReasoning,
  accumulateToolCall,
  finalizeToolCalls,
  usageFromChunk,
} from '../stream/accumulate.js';
import type { FinishChunk, Message, StreamChunk, ToolCall } from '../types.js';

export interface ChatMachineContext {
  /**
   * The conversation: the messages passed with `SEND`, plus the assistant
   * reply, which is appended when the response completes (`DONE`).
   */
  messages: Message[];
  error: string | null;
  /** Answer text of the response in progress. */
  streamBuffer: string;
  /** Reasoning text of the response in progress, for display. */
  reasoningBuffer: string;
  /** Reasoning blocks with their signatures — what the reply message stores. */
  reasoning: Array<{ text: string; signature?: string }>;
  /** Tool calls so far, arguments assembled from deltas. */
  toolCalls: ToolCall[];
  usage: FinishChunk['usage'];
}

export type ChatMachineEvent =
  | { type: 'SEND'; messages: Message[] }
  | { type: 'CHUNK'; chunk: StreamChunk }
  /** `messageId` sets the committed reply's id (e.g. to keep a UI key stable). */
  | { type: 'DONE'; messageId?: string }
  /** Replace the conversation without sending (load or edit history). Not allowed mid-request. */
  | { type: 'SET_MESSAGES'; messages: Message[] }
  | { type: 'ERROR'; error: string }
  | { type: 'ABORT' }
  | { type: 'RETRY' }
  | { type: 'RESET' };

/** Context for a fresh response (everything except the conversation). */
const EMPTY_RESPONSE = {
  error: null,
  streamBuffer: '',
  reasoningBuffer: '',
  reasoning: [],
  toolCalls: [],
  usage: undefined,
} satisfies Omit<ChatMachineContext, 'messages'>;

/**
 * Chat state machine.
 *
 * ```
 *   idle ──SEND──► connecting ──CHUNK──► streaming ──CHUNK──┐
 *                    │  │  │               │  │  │ ◄────────┘
 *                    │  │  └─────DONE──────┼──┼──┴─► done
 *                    │  └────────ERROR─────┼──┴────► error ──RETRY──► connecting
 *                    └───────────ABORT─────┴───────► aborted
 *
 *   done / error / aborted ──SEND──► connecting   (next turn)
 *   idle / done / error / aborted ──SET_MESSAGES──► idle   (load or edit history)
 *   any state but connecting/streaming ──RESET──► idle
 * ```
 *
 * One actor serves the whole conversation: each turn, `SEND` the full
 * history (`[...context.messages, newUserMessage]`); on `DONE` the reply is
 * appended to `messages`. No state is `final` — that would stop the actor.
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
    ...EMPTY_RESPONSE,
  },
  states: {
    /** Waiting for the user to send a message. */
    idle: {
      on: {
        SEND: { target: 'connecting', actions: 'startRequest' },
        RESET: { actions: 'reset' },
        SET_MESSAGES: { actions: 'setMessages' },
      },
    },

    /** Request is in-flight, waiting for the first chunk. */
    connecting: {
      on: {
        CHUNK: { target: 'streaming', actions: 'addChunk' },
        ERROR: { target: 'error', actions: 'setError' },
        DONE: { target: 'done', actions: 'commitResponse' },
        ABORT: { target: 'aborted' },
      },
    },

    /** Receiving stream chunks from the model. */
    streaming: {
      on: {
        CHUNK: { target: 'streaming', actions: 'addChunk' },
        DONE: { target: 'done', actions: 'commitResponse' },
        ERROR: { target: 'error', actions: 'setError' },
        ABORT: { target: 'aborted' },
      },
    },

    /** Stream completed successfully; the reply is in `messages`. */
    done: {
      on: {
        SEND: { target: 'connecting', actions: 'startRequest' },
        RESET: { target: 'idle', actions: 'reset' },
        SET_MESSAGES: { target: 'idle', actions: 'setMessages' },
      },
    },

    /** An error occurred. */
    error: {
      on: {
        // Re-issue the same request: clear the partial response, keep messages.
        RETRY: { target: 'connecting', actions: 'clearResponse' },
        SEND: { target: 'connecting', actions: 'startRequest' },
        RESET: { target: 'idle', actions: 'reset' },
        SET_MESSAGES: { target: 'idle', actions: 'setMessages' },
      },
    },

    /** Cancelled. The partial reply stays in the buffers, not in `messages`. */
    aborted: {
      on: {
        SEND: { target: 'connecting', actions: 'startRequest' },
        RESET: { target: 'idle', actions: 'reset' },
        SET_MESSAGES: { target: 'idle', actions: 'setMessages' },
      },
    },
  },
}).provide({
  actions: {
    startRequest: assign(({ event }) => {
      if (event.type !== 'SEND') return {};
      return { messages: event.messages, ...EMPTY_RESPONSE };
    }),

    clearResponse: assign(() => ({ ...EMPTY_RESPONSE })),

    reset: assign(() => ({ messages: [], ...EMPTY_RESPONSE })),

    setError: assign(({ event }) => (event.type === 'ERROR' ? { error: event.error } : {})),

    addChunk: assign(({ context, event }) => {
      if (event.type !== 'CHUNK') return {};
      const chunk = event.chunk;

      // Single-choice only: text from several choices (n > 1) would interleave.
      return {
        streamBuffer:
          chunk.type === 'text-delta'
            ? context.streamBuffer + chunk.textDelta
            : context.streamBuffer,
        reasoningBuffer:
          chunk.type === 'reasoning-delta'
            ? context.reasoningBuffer + chunk.textDelta
            : context.reasoningBuffer,
        reasoning: accumulateReasoning(context.reasoning, chunk),
        toolCalls: accumulateToolCall(context.toolCalls, chunk),
        usage: usageFromChunk(chunk) ?? context.usage,
      };
    }),

    setMessages: assign(({ event }) => {
      if (event.type !== 'SET_MESSAGES') return {};
      return { messages: event.messages, ...EMPTY_RESPONSE };
    }),

    commitResponse: assign(({ context, event }) => {
      const hasOutput =
        context.streamBuffer !== '' || context.toolCalls.length > 0 || context.reasoning.length > 0;
      if (!hasOutput) return {};
      const reply: Message = {
        id: (event.type === 'DONE' && event.messageId) || generateId(),
        role: 'assistant',
        content: context.streamBuffer,
        createdAt: new Date(),
        toolCalls: context.toolCalls.length ? finalizeToolCalls(context.toolCalls) : undefined,
        reasoning: context.reasoning.length ? context.reasoning : undefined,
      };
      return { messages: [...context.messages, reply] };
    }),
  },
});
