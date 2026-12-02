/**
 * The logic behind `useChat`, with no React dependency: a `chatMachine`
 * actor driven by `streamChat()`, plus tool round trips. `useChat` only
 * subscribes React to it, so everything here is testable without a DOM —
 * and another framework binding could reuse it as is.
 */

import { createActor } from 'xstate';
import { generateId } from '../id.js';
import { chatMachine } from '../state/chat-machine.js';
import type { StreamPipelineOptions } from '../stream/pipeline.js';
import { streamChat } from '../stream/pipeline.js';
import type { CompletionUsage, ContentPart, Message, ToolCall, ToolResult } from '../types.js';

/** Where the current request stands. */
export type ChatStatus = 'idle' | 'connecting' | 'streaming' | 'done' | 'error' | 'aborted';

/** Options for `useChat` (and the store behind it). */
export interface UseChatOptions extends Omit<StreamPipelineOptions, 'messages' | 'abortSignal'> {
  /** Conversation to start with. */
  initialMessages?: Message[];
  /**
   * Run a tool in the browser. Return its result to answer the call; return
   * `undefined` to leave it for `addToolResult` (e.g. to ask the user first).
   * A thrown error is sent back to the backend as the tool's error.
   */
  onToolCall?: (args: { toolCall: ToolCall }) => unknown | Promise<unknown>;
  /**
   * How many times one `send` may automatically continue after answering
   * tool calls via `onToolCall`. Guards against tool loops. Default 5.
   */
  maxSteps?: number;
  /** Called with each completed assistant reply. */
  onFinish?: (message: Message) => void;
  /** Called when a request fails (not when it is stopped). */
  onError?: (error: Error) => void;
}

/** What `useChat` renders from. */
export interface ChatSnapshot {
  /** The conversation, including the assistant reply while it streams (and after it fails or is stopped). */
  messages: Message[];
  status: ChatStatus;
  error: string | null;
  /** Token usage of the last reply, if the backend reported it. */
  usage: CompletionUsage | undefined;
  /** Tool calls of the last reply still waiting for a result (`addToolResult`). */
  pendingToolCalls: ToolCall[];
}

export interface ChatStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ChatSnapshot;
  /** Add a user message and stream the reply. Ignored while a request or tool is running. */
  send: (content: string | ContentPart[]) => Promise<void>;
  /** Abort the current request; the partial reply stays visible. */
  stop: () => void;
  /** Re-send the last request: retry after an error or stop, or regenerate the last reply. */
  retry: () => Promise<void>;
  /** Answer a pending tool call; continues the conversation once all calls are answered. */
  addToolResult: (toolCallId: string, result: unknown) => Promise<void>;
  /** Replace the conversation (load or edit history). Stops a running request. */
  setMessages: (messages: Message[]) => void;
  /** Clear the conversation. Stops a running request. */
  reset: () => void;
}

const DEFAULT_MAX_STEPS = 5;

/** Options that belong to the store, not to `streamChat()`. */
function pipelineOptions(options: UseChatOptions): Omit<StreamPipelineOptions, 'messages'> {
  const {
    initialMessages: _initial,
    onToolCall: _onToolCall,
    maxSteps: _maxSteps,
    onFinish: _onFinish,
    onError: _onError,
    ...rest
  } = options;
  return rest;
}

/**
 * Create a chat store. `getOptions` is called whenever options are needed,
 * so callers can change them (headers, callbacks) between requests.
 */
export function createChatStore(getOptions: () => UseChatOptions): ChatStore {
  const actor = createActor(chatMachine).start();
  const initial = getOptions().initialMessages;
  if (initial?.length) actor.send({ type: 'SET_MESSAGES', messages: initial });

  const listeners = new Set<() => void>();
  let controller: AbortController | null = null;
  /** Messages sent with the last request, for `retry`. */
  let lastRequest: Message[] | null = null;
  /** Id the in-progress reply will keep once committed. */
  let draftId = generateId();
  /** Results collected for the last reply's tool calls. */
  let toolResults = new Map<string, ToolResult>();
  /** Automatic continuations used since the last `send`. */
  let steps = 0;
  /** True while `onToolCall` handlers run. */
  let runningTools = false;
  let snapshot: ChatSnapshot | null = null;
  /** Bumped by `reset`/`setMessages`, so work started before them stops. */
  let generation = 0;

  const notify = () => {
    snapshot = null;
    for (const listener of listeners) listener();
  };
  actor.subscribe(notify);

  const status = () => String(actor.getSnapshot().value) as ChatStatus;
  const busy = () => status() === 'connecting' || status() === 'streaming' || runningTools;

  /** Tool calls of the last message, if it is an assistant reply, not yet answered. */
  function pendingCalls(): ToolCall[] {
    const { context } = actor.getSnapshot();
    const last = context.messages.at(-1);
    if (status() !== 'done' || last?.role !== 'assistant' || !last.toolCalls) return [];
    return last.toolCalls.filter((call) => !toolResults.has(call.id));
  }

  function buildSnapshot(): ChatSnapshot {
    const { context } = actor.getSnapshot();
    const s = status();
    const hasDraft =
      context.streamBuffer !== '' || context.toolCalls.length > 0 || context.reasoning.length > 0;
    const showDraft = hasDraft && s !== 'idle' && s !== 'done';
    const messages = showDraft
      ? [
          ...context.messages,
          {
            id: draftId,
            role: 'assistant' as const,
            content: context.streamBuffer,
            toolCalls: context.toolCalls.length ? context.toolCalls : undefined,
            reasoning: context.reasoning.length ? context.reasoning : undefined,
          },
        ]
      : context.messages;
    return {
      messages,
      status: s,
      error: context.error,
      usage: context.usage,
      pendingToolCalls: pendingCalls(),
    };
  }

  async function request(messages: Message[]): Promise<void> {
    const options = getOptions();
    const gen = generation;
    const abort = new AbortController();
    controller = abort;
    lastRequest = messages;
    draftId = generateId();
    toolResults = new Map();
    actor.send({ type: 'SEND', messages });

    try {
      for await (const chunk of streamChat({
        ...pipelineOptions(options),
        messages,
        abortSignal: abort.signal,
      })) {
        if (chunk.type === 'error') {
          if (chunk.code === 'ABORTED') {
            actor.send({ type: 'ABORT' });
          } else {
            actor.send({ type: 'ERROR', error: chunk.error });
            getOptions().onError?.(Object.assign(new Error(chunk.error), { code: chunk.code }));
          }
          return;
        }
        actor.send({ type: 'CHUNK', chunk });
      }
    } finally {
      if (controller === abort) controller = null;
    }

    if (gen !== generation) return;
    actor.send({ type: 'DONE', messageId: draftId });
    const reply = actor.getSnapshot().context.messages.at(-1);
    if (reply?.role !== 'assistant') return;
    getOptions().onFinish?.(reply);
    if (reply.toolCalls?.length) await runTools(reply.toolCalls);
  }

  /** Answer tool calls through `onToolCall`, then continue if every call has a result. */
  async function runTools(calls: ToolCall[]): Promise<void> {
    const { onToolCall, maxSteps = DEFAULT_MAX_STEPS } = getOptions();
    if (!onToolCall || steps >= maxSteps) return;
    const gen = generation;

    runningTools = true;
    notify();
    try {
      for (const toolCall of calls) {
        try {
          const result = await onToolCall({ toolCall });
          if (result !== undefined) record(toolCall, result);
        } catch (err) {
          record(toolCall, null, err instanceof Error ? err : new Error(String(err)));
        }
      }
    } finally {
      runningTools = false;
      notify();
    }
    if (gen === generation && calls.every((call) => toolResults.has(call.id))) {
      steps++;
      await continueWithResults(calls);
    }
  }

  function record(toolCall: ToolCall, result: unknown, error?: Error): void {
    toolResults.set(toolCall.id, {
      toolCallId: toolCall.id,
      toolName: toolCall.function.name,
      result,
      ...(error ? { error } : {}),
    });
  }

  /** Send the answered tool calls back as one `tool` message. */
  async function continueWithResults(calls: ToolCall[]): Promise<void> {
    const results = calls.map((call) => toolResults.get(call.id) as ToolResult);
    const { messages } = actor.getSnapshot().context;
    await request([
      ...messages,
      { id: generateId(), role: 'tool', content: '', toolResults: results },
    ]);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot() {
      if (!snapshot) snapshot = buildSnapshot();
      return snapshot;
    },

    async send(content) {
      if (busy()) return;
      steps = 0;
      const { messages } = actor.getSnapshot().context;
      await request([
        ...messages,
        { id: generateId(), role: 'user', content, createdAt: new Date() },
      ]);
    },

    stop() {
      controller?.abort();
    },

    async retry() {
      if (busy() || !lastRequest) return;
      await request(lastRequest);
    },

    async addToolResult(toolCallId, result) {
      const call = pendingCalls().find((c) => c.id === toolCallId);
      if (!call || busy()) return;
      record(call, result);
      notify();
      const last = actor.getSnapshot().context.messages.at(-1);
      const calls = last?.toolCalls ?? [];
      if (calls.every((c) => toolResults.has(c.id))) await continueWithResults(calls);
    },

    setMessages(messages) {
      generation++;
      controller?.abort();
      if (busy()) actor.send({ type: 'ABORT' });
      lastRequest = null;
      toolResults = new Map();
      actor.send({ type: 'SET_MESSAGES', messages });
    },

    reset() {
      generation++;
      controller?.abort();
      if (busy()) actor.send({ type: 'ABORT' });
      lastRequest = null;
      toolResults = new Map();
      actor.send({ type: 'RESET' });
    },
  };
}
