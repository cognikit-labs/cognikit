// @cognikit/core - Core types, streaming primitives, and utilities
// for the CogniKit ecosystem.

export const VERSION = '0.1.1';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type {
  // Primitives
  ID,
  // Message System
  MessageRole,
  Annotation,
  Message,
  // Tool System
  ToolParameters,
  ToolDefinition,
  ToolCall,
  ToolResult,
  // Streaming Protocol
  StreamChunk,
  TextDeltaChunk,
  ToolCallDeltaChunk,
  ToolCallChunk,
  ToolResultChunk,
  ErrorChunk,
  FinishChunk,
  MetadataChunk,
  // Usage & Completion
  CompletionUsage,
  ChatResponse,
  // Provider & Configuration
  Provider,
  ChatOptions,
  // Streaming Pipeline
  StreamingOptions,
  StreamReader,
  // State Machine Lifecycle
  StreamingState,
  ToolCallState,
} from './types.js';

// ---------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------

export type {
  SSEEvent,
  RetryConfig,
  RetryableError,
  StreamPipelineOptions,
  RunChatOptions,
  StreamMiddleware,
  RequestContext,
  RequestTransform,
} from './stream/index.js';
export {
  // SSE parsing
  parseSSEStream,
  // Chunk decoding
  readStreamChunks,
  readStreamChunksWithCallback,
  collectStreamChunks,
  // Retry
  isRetryableError,
  calculateBackoff,
  DEFAULT_RETRY_CONFIG,
  // Full pipeline
  streamChat,
  runChat,
  // Middleware
  authMiddleware,
  debugMiddleware,
  // Dedup
  createDedupCache,
  defaultDedupKey,
} from './stream/index.js';

// ---------------------------------------------------------------------------
// State Machines
// ---------------------------------------------------------------------------

export type {
  ChatMachineContext,
  ChatMachineEvent,
  StreamMachineContext,
  StreamMachineEvent,
} from './state/index.js';
export { chatMachine, streamMachine } from './state/index.js';
