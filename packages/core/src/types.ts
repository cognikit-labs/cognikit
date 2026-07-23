// Core types for the CogniKit ecosystem.
// These types define the protocol contract that all packages build on.
// Zero external dependencies — pure TypeScript interfaces and type aliases.

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** A unique identifier, typically a UUID or nanoid string. */
export type ID = string;

// ---------------------------------------------------------------------------
// Message System
// ---------------------------------------------------------------------------

/**
 * The role of a participant in a conversation.
 * - `user`: end-user input
 * - `assistant`: model-generated response
 * - `system`: system-level instructions (prompt engineering)
 * - `tool`: result of a tool invocation fed back to the model
 */
export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';

/**
 * An annotation attached to a message — citations, sources, warnings, etc.
 */
export interface Annotation {
  type: 'citation' | 'source' | 'warning' | 'info';
  text: string;
  /** Optional URL for citation / source links. */
  url?: string;
}

/**
 * A single piece of multi-modal message content.
 *
 * `url` and `data` (a base64-encoded string) are mutually exclusive ways to
 * supply the underlying bytes for `image`/`file` parts — providers vary in
 * which they accept; your backend is responsible for translating to
 * whichever the target provider expects.
 *
 * This covers *input* content only. Streamed *generated* multi-modal
 * output (e.g. image-generation chunks) would need its own `StreamChunk`
 * variants and is not yet supported — see ROADMAP.md.
 */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; url?: string; data?: string; mimeType?: string }
  | { type: 'file'; url?: string; data?: string; mimeType?: string; filename?: string };

/**
 * A single conversation message.
 *
 * Messages are the core data structure flowing through the entire library.
 * They can carry text or multi-modal content, tool calls (model → tools),
 * tool results (tools → model), and annotations for citations or warnings.
 */
export interface Message {
  id: ID;
  role: MessageRole;
  /** Plain text, or an ordered list of multi-modal content parts. */
  content: string | ContentPart[];
  createdAt?: Date;
  /** Tool calls the model requested in this message (assistant messages only). */
  toolCalls?: ToolCall[];
  /** Results of tool executions fed back to the model (tool messages only). */
  toolResults?: ToolResult[];
  /** Arbitrary metadata for framework bindings or persistence layers. */
  annotations?: Annotation[];
  /** Opaque metadata bag — use for custom fields without breaking the type. */
  metadata?: Record<string, unknown>;
  /**
   * Reasoning/thinking blocks produced by the model for this message, if
   * the provider supports extended thinking. Preserve and re-send verbatim
   * (including `signature`) on subsequent turns — Anthropic requires this
   * for tool-use continuation with extended thinking enabled.
   */
  reasoning?: Array<{ text: string; signature?: string }>;
}

// ---------------------------------------------------------------------------
// Tool System
// ---------------------------------------------------------------------------

/**
 * Schema for tool parameters.
 *
 * We accept Zod schemas (recommended) or raw JSON Schema objects
 * to keep the core package dependency-free.
 */
export type ToolParameters = unknown; // Zod schema | JSON Schema

/**
 * Definition of a tool the model can call.
 *
 * Tools are registered before a chat request and the model may choose
 * to invoke them during generation. The `execute` function runs on the
 * client side (or server if configured).
 */
export interface ToolDefinition<TPayload = Record<string, unknown>> {
  /** Unique name used to identify the tool (e.g. "get_weather", "search_docs"). */
  name: string;
  /** Human-readable description — the model uses this to decide when to call. */
  description: string;
  /** Parameter schema (Zod schema or JSON Schema). */
  parameters?: ToolParameters;
  /**
   * Client-side execution function.
   * Receives the parsed arguments and returns a result (or throws).
   * If omitted, the tool call is rendered for the developer to handle.
   */
  execute?: (args: TPayload) => Promise<unknown> | unknown;
}

/**
 * A request from the model to invoke a tool.
 *
 * Tool calls appear in assistant messages during streaming or after completion.
 * The `arguments` field is a JSON string that must be parsed before execution.
 */
export interface ToolCall {
  id: ID;
  type: 'function';
  function: {
    name: string;
    /** JSON-encoded arguments string. Parse with JSON.parse(). */
    arguments: string;
  };
}

/**
 * The result of executing a tool call, fed back to the model.
 */
export interface ToolResult {
  /** Matches the ToolCall.id this result belongs to. */
  toolCallId: ID;
  /** Matches the ToolCall.function.name. */
  toolName: string;
  /** The return value of the tool execution (serializable). */
  result: unknown;
  /** If the tool threw an error, it is captured here. */
  error?: Error;
}

// ---------------------------------------------------------------------------
// Streaming Protocol
// ---------------------------------------------------------------------------

/**
 * Every stream event in CogniKit's protocol has one of these types.
 *
 * This is a discriminated union — switch on `type` for full type narrowing.
 * The SSE parser emits these chunks in order as the model generates.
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

/** A piece of generated text content. */
export interface TextDeltaChunk {
  type: 'text-delta';
  /** Incremental text — concatenate with previous deltas to build the message. */
  textDelta: string;
  /**
   * Which completion choice/candidate this chunk belongs to, for providers
   * that can stream more than one (e.g. OpenAI's `n` parameter, Gemini's
   * multiple candidates). Absent or `0` for the common single-choice case.
   */
  index?: number;
}

/** An incremental chunk of tool call argument JSON. */
export interface ToolCallDeltaChunk {
  type: 'tool-call-delta';
  toolCallId: ID;
  /** Partial JSON string — concatenate with previous deltas for the full arguments. */
  delta: string;
  /**
   * The provider's own raw correlation key for this call slot (e.g. OpenAI's
   * `tool_calls[].index`, Anthropic's content block `index`) — used
   * internally to resolve `toolCallId` across chunks that only carry an
   * index, not the real id. Exposed for debugging; consumers should key off
   * `toolCallId`, not this field.
   */
  providerIndex?: string;
  /** Which completion choice/candidate this chunk belongs to. See `TextDeltaChunk.index`. */
  index?: number;
}

/** A complete tool call issued by the model. */
export interface ToolCallChunk {
  type: 'tool-call';
  toolCall: ToolCall;
  /** See `ToolCallDeltaChunk.providerIndex`. */
  providerIndex?: string;
  /** Which completion choice/candidate this chunk belongs to. See `TextDeltaChunk.index`. */
  index?: number;
}

/** The result of a tool execution, sent back to the model or displayed. */
export interface ToolResultChunk {
  type: 'tool-result';
  toolResult: ToolResult;
}

/** An error encountered during streaming. */
export interface ErrorChunk {
  type: 'error';
  /** Human-readable error message. */
  error: string;
  /** Optional machine-readable error code. */
  code?: string;
}

/** The stream has finished. */
export interface FinishChunk {
  type: 'finish';
  /** Why the model stopped: natural stop, token limit, tool call, or error. */
  finishReason: 'stop' | 'length' | 'tool-calls' | 'error' | 'content-filter';
  /** Usage statistics for the request (if provided by the API). */
  usage?: CompletionUsage;
  /** Which completion choice/candidate finished. See `TextDeltaChunk.index`. */
  index?: number;
}

/** Arbitrary metadata emitted during the stream. */
export interface MetadataChunk {
  type: 'metadata';
  metadata: Record<string, unknown>;
}

/**
 * A piece of the model's reasoning/thinking trace (Anthropic's extended
 * thinking, OpenAI/DeepSeek-style `reasoning_content`), distinct from the
 * final answer text.
 */
export interface ReasoningDeltaChunk {
  type: 'reasoning-delta';
  /** Incremental reasoning text — concatenate with previous deltas. */
  textDelta: string;
  /**
   * Present only on the final delta of a reasoning block (Anthropic's
   * `signature_delta`). Must be preserved and replayed verbatim on the
   * corresponding `Message.reasoning` entry if this block is sent back to
   * the model on a later turn — Anthropic requires it for tool-use
   * continuation with extended thinking enabled.
   */
  signature?: string;
  /** Which completion choice/candidate this chunk belongs to. See `TextDeltaChunk.index`. */
  index?: number;
}

// ---------------------------------------------------------------------------
// Usage & Completion
// ---------------------------------------------------------------------------

/** Token usage statistics for a completion request. */
export interface CompletionUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/** The final result of a completed chat request. */
export interface ChatResponse {
  id: ID;
  message: Message;
  finishReason: FinishChunk['finishReason'];
  usage?: CompletionUsage;
  /** Raw response for debugging. */
  rawResponse?: unknown;
}

// ---------------------------------------------------------------------------
// Provider & Configuration
// ---------------------------------------------------------------------------

/**
 * Protocol-agnostic provider configuration.
 *
 * CogniKit is provider-agnostic — this object describes *where* to send
 * requests, not *which* model provider to use. Your backend handles
 * provider routing.
 */
export interface Provider {
  /** Full URL to the chat completions endpoint. */
  api: string;
  /** Custom headers (Authorization, etc.) sent with every request. */
  headers?: Record<string, string>;
  /** Custom fetch implementation (useful for middleware, testing, or edge runtimes). */
  fetch?: typeof fetch;
}

/**
 * Options for initiating a streaming chat request.
 *
 * This is the primary configuration object passed to the streaming pipeline
 * and ultimately to framework-specific hooks like useChat().
 */
export interface ChatOptions {
  /** Provider API endpoint. */
  api: string;
  /** Model identifier (e.g. "gpt-4o", "claude-sonnet-4-20250514"). */
  model?: string;
  /** Conversation history — typically the caller manages this array. */
  messages: Message[];
  /** Tools available for the model to call. */
  tools?: ToolDefinition[];
  /** System prompt that guides the model's behavior. */
  system?: string;
  /** Maximum tokens to generate. */
  maxTokens?: number;
  /** Sampling temperature (0-2). Lower = more deterministic. */
  temperature?: number;
  /** Nucleus sampling — consider tokens comprising the top P probability mass. */
  topP?: number;
  /** One or more sequences where generation should stop. */
  stop?: string | string[];
  /** Penalize tokens that have already appeared, encouraging new topics. */
  presencePenalty?: number;
  /** Penalize tokens by how often they've already appeared, discouraging repetition. */
  frequencyPenalty?: number;
  /** Seed for (best-effort) deterministic sampling. */
  seed?: number;
  /** Constrain the response format — plain text, JSON object, or a JSON Schema. */
  responseFormat?:
    | { type: 'text' }
    | { type: 'json_object' }
    | { type: 'json_schema'; schema: unknown };
  /** Control whether/which tool the model must call. */
  toolChoice?: 'auto' | 'none' | 'required' | { type: 'function'; name: string };
  /**
   * Request a streaming (default) or plain, non-streaming response.
   * `streamChat()`/`runChat()` always yield/return the same `StreamChunk`
   * shapes either way — a non-streaming response is decoded into the same
   * chunks in one batch rather than incrementally.
   */
  stream?: boolean;
  /** Custom HTTP headers for this specific request. */
  headers?: Record<string, string>;
  /** AbortSignal for cancelling an in-flight request. */
  abortSignal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// Streaming Pipeline
// ---------------------------------------------------------------------------

/**
 * Configuration for the streaming pipeline.
 *
 * This is the lower-level API used internally by hooks and components.
 * Most consumers use ChatOptions or framework hooks instead.
 */
export interface StreamingOptions {
  provider: Provider;
  signal?: AbortSignal;
  /** Called for every parsed stream chunk. */
  onChunk?: (chunk: StreamChunk) => void;
  /** Called on non-recoverable errors. */
  onError?: (error: Error) => void;
  /** Called when the stream ends (success or error). */
  onFinish?: () => void;
}

/**
 * A stream reader that yields parsed chunks.
 *
 * Framework bindings consume this interface to adapt streaming
 * to framework-specific reactive primitives (React hooks, Vue composables, etc.).
 */
export interface StreamReader {
  /** Returns an async iterable of parsed stream chunks. */
  read(): AsyncIterable<StreamChunk>;
}

// ---------------------------------------------------------------------------
// State Machine Lifecycle
// ---------------------------------------------------------------------------

/**
 * The lifecycle states of a streaming chat request.
 *
 * Used by state machines (XState v5) to track request progress.
 */
export type StreamingState = 'idle' | 'connecting' | 'streaming' | 'aborted' | 'error' | 'done';

/**
 * The lifecycle states of a tool call execution.
 */
export type ToolCallState = 'pending' | 'executing' | 'success' | 'error';
