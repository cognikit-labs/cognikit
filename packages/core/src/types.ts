// Core types: the message model and the streaming protocol every package builds on.

// Messages

/** A unique identifier, typically a UUID or nanoid string. */
export type ID = string;

/** Who wrote a message. `tool` messages carry tool results back to the model. */
export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';

/** A citation, source, warning or note attached to a message. */
export interface Annotation {
  type: 'citation' | 'source' | 'warning' | 'info';
  text: string;
  url?: string;
}

/**
 * One piece of multi-modal input. For `image`/`file`, set either `url` or
 * base64 `data`.
 */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; url?: string; data?: string; mimeType?: string }
  | { type: 'file'; url?: string; data?: string; mimeType?: string; filename?: string };

/** A conversation message. */
export interface Message {
  id: ID;
  role: MessageRole;
  /** Plain text, or an ordered list of multi-modal parts. */
  content: string | ContentPart[];
  createdAt?: Date;
  /** Tool calls the model requested (assistant messages). */
  toolCalls?: ToolCall[];
  /** Results of executed tools (tool messages). */
  toolResults?: ToolResult[];
  annotations?: Annotation[];
  /** Free-form data for your app or persistence layer. */
  metadata?: Record<string, unknown>;
  /**
   * Reasoning/thinking blocks from the model. Send them back unchanged
   * (including `signature`) on later turns; some models require that when
   * reasoning is combined with tool use.
   */
  reasoning?: Array<{ text: string; signature?: string }>;
}

// Tools

/** Tool parameter schema, as a JSON Schema object. Sent to the backend as-is. */
export type ToolParameters = unknown;

/** A tool the model may call. */
export interface ToolDefinition<TPayload = Record<string, unknown>> {
  /** Unique name, e.g. `get_weather`. */
  name: string;
  /** What the tool does — the model uses this to decide when to call it. */
  description: string;
  parameters?: ToolParameters;
  /** Optional client-side implementation. */
  execute?: (args: TPayload) => Promise<unknown> | unknown;
}

/** A tool invocation requested by the model. */
export interface ToolCall {
  id: ID;
  type: 'function';
  function: {
    name: string;
    /** JSON-encoded arguments; parse with `JSON.parse`. */
    arguments: string;
  };
}

/** The outcome of running a tool, sent back to the model. */
export interface ToolResult {
  /** The `ToolCall.id` this result answers. */
  toolCallId: ID;
  toolName: string;
  /** The tool's (serializable) return value. */
  result: unknown;
  /** Set if the tool threw. */
  error?: Error;
}

// Streaming protocol

/**
 * Everything a stream can emit. Switch on `type` to narrow.
 *
 * Chunks that carry `index` belong to one completion choice when the
 * backend streams several; it is absent or `0` in the usual single-choice case.
 */
export type StreamChunk =
  | TextDeltaChunk
  | ToolCallDeltaChunk
  | ToolCallChunk
  | ToolResultChunk
  | ErrorChunk
  | FinishChunk
  | MetadataChunk
  | ReasoningDeltaChunk;

/** A piece of answer text — concatenate deltas to build the message. */
export interface TextDeltaChunk {
  type: 'text-delta';
  textDelta: string;
  index?: number;
}

/** A piece of a tool call's JSON arguments — append to that call's `arguments`. */
export interface ToolCallDeltaChunk {
  type: 'tool-call-delta';
  toolCallId: ID;
  delta: string;
  index?: number;
}

/** A tool call starts. Its `arguments` may be empty and filled in by deltas. */
export interface ToolCallChunk {
  type: 'tool-call';
  toolCall: ToolCall;
  index?: number;
}

/** A tool result, sent by the backend or shown in the UI. */
export interface ToolResultChunk {
  type: 'tool-result';
  toolResult: ToolResult;
}

/** Something went wrong. The stream reports errors as chunks; it never throws. */
export interface ErrorChunk {
  type: 'error';
  error: string;
  /** Machine-readable code, e.g. `STREAM_ERROR`, `STREAM_INTERRUPTED`, `API_ERROR`. */
  code?: string;
}

/** The model stopped (for one choice, when `index` is set). */
export interface FinishChunk {
  type: 'finish';
  finishReason: 'stop' | 'length' | 'tool-calls' | 'error' | 'content-filter';
  usage?: CompletionUsage;
  index?: number;
}

/**
 * Anything else worth surfacing: model info, retry notices
 * (`event: 'retry'`), or usage sent separately from the finish
 * (`event: 'usage'`).
 */
export interface MetadataChunk {
  type: 'metadata';
  metadata: Record<string, unknown>;
}

/** A piece of the model's reasoning/thinking, separate from the answer text. */
export interface ReasoningDeltaChunk {
  type: 'reasoning-delta';
  textDelta: string;
  /**
   * Set on the chunk that closes a reasoning block, if the model signs its
   * reasoning. Keep it with the block in `Message.reasoning`.
   */
  signature?: string;
  index?: number;
}

/** Token counts for a request. */
export interface CompletionUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/** The result `runChat()` resolves with. */
export interface ChatResponse {
  id: ID;
  message: Message;
  finishReason: FinishChunk['finishReason'];
  usage?: CompletionUsage;
  rawResponse?: unknown;
}

// Request options

/** Options for a chat request, shared by `streamChat()` and `runChat()`. */
export interface ChatOptions {
  /** Your backend's chat endpoint. */
  api: string;
  /** Model id, passed through to the backend. */
  model?: string;
  /** The full conversation so far. */
  messages: Message[];
  tools?: ToolDefinition[];
  system?: string;
  maxTokens?: number;
  /** 0–2; lower is more deterministic. */
  temperature?: number;
  topP?: number;
  stop?: string | string[];
  presencePenalty?: number;
  frequencyPenalty?: number;
  /** Best-effort deterministic sampling. */
  seed?: number;
  responseFormat?:
    | { type: 'text' }
    | { type: 'json_object' }
    | { type: 'json_schema'; schema: unknown };
  toolChoice?: 'auto' | 'none' | 'required' | { type: 'function'; name: string };
  /**
   * `false` requests a plain JSON response. You still get the same chunks,
   * just all at once instead of incrementally. Default `true`.
   */
  stream?: boolean;
  headers?: Record<string, string>;
  /**
   * Cookie handling for the request, passed to `fetch`. Set `'include'` to
   * send cookies to a backend on another origin (it must allow credentials
   * in its CORS headers). Default: the `fetch` default (`'same-origin'`).
   */
  credentials?: RequestCredentials;
  /**
   * Longest silence allowed from the backend, in ms — while waiting for the
   * response and between bytes of the stream. On expiry the request is
   * aborted: before any output it is retried like a network error; after
   * output the stream ends with a `STREAM_INTERRUPTED` error. Backends can
   * send `: keep-alive` comments during long pauses. Default 60000; `0`
   * disables it.
   */
  timeout?: number;
  abortSignal?: AbortSignal;
}

/** Lifecycle of a streaming request. */
export type StreamingState = 'idle' | 'connecting' | 'streaming' | 'aborted' | 'error' | 'done';

/** Lifecycle of a tool call's execution. */
export type ToolCallState = 'pending' | 'executing' | 'success' | 'error';
