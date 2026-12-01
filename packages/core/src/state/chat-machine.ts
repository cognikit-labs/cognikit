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
import { generateId } from '../id.js';
import {
  accumulateReasoning,
  accumulateToolCall,
  finalizeToolCalls,
  usageFromChunk,
} from '../stream/accumulate.js';
import type { FinishChunk, Message, StreamChunk, ToolCall } from '../types.js';

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

/** The machine's extended state (data). */
export interface ChatMachineContext {
  /**
   * The conversation: the messages passed with `SEND`, plus the assistant
   * reply, which is appended when the response completes (`DONE`).
   */
  messages: Message[];
  /** Error message if the request failed. */
  error: string | null;
  /** Accumulated text content from the current streaming response. */
  streamBuffer: string;
  /** Accumulated reasoning/thinking text from the current streaming response. */
  reasoningBuffer: string;
  /**
   * Reasoning blocks from the current response, with Anthropic's
   * `signature` preserved — what gets stored on the committed message's
   * `reasoning` field. `reasoningBuffer` is the same text, flattened, for display.
   */
  reasoning: Array<{ text: string; signature?: string }>;
  /** Tool calls from the current response, with arguments assembled from deltas. */
  toolCalls: ToolCall[];
  /** Usage stats from the finish chunk (or a separate usage event). */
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
 *   any state but connecting/streaming ──RESET──► idle
 * ```
 *
 * No state is `final`: a final top-level state would stop the actor, so it
 * could never take another turn. One actor drives a whole conversation —
 * send `SEND` with the full message history (typically
 * `[...snapshot.context.messages, newUserMessage]`) for each turn. On
 * `DONE`, the assistant reply (text, tool calls, reasoning) is appended to
 * `messages`.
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
      },
    },

    /** An error occurred. */
    error: {
      on: {
        // Re-issue the same request: clear the partial response, keep messages.
        RETRY: { target: 'connecting', actions: 'clearResponse' },
        SEND: { target: 'connecting', actions: 'startRequest' },
        RESET: { target: 'idle', actions: 'reset' },
      },
    },

    /**
     * The user cancelled the request. The partial response stays in the
     * buffers (not committed to `messages`) so the UI can still show it.
     */
    aborted: {
      on: {
        SEND: { target: 'connecting', actions: 'startRequest' },
        RESET: { target: 'idle', actions: 'reset' },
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

      // Known limitation (mirrors runChat(), see pipeline.ts): this
      // accumulates text-delta chunks regardless of `chunk.index`, so a
      // request with multiple completion choices/candidates (n > 1) will
      // interleave their text into one garbled streamBuffer. This machine
      // is a single-response state store; multi-candidate consumers should
      // read streamChat()'s raw, index-tagged chunks directly instead.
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

    commitResponse: assign(({ context }) => {
      const hasOutput =
        context.streamBuffer !== '' || context.toolCalls.length > 0 || context.reasoning.length > 0;
      if (!hasOutput) return {};
      const reply: Message = {
        id: generateId(),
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
