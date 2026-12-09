// Public API of @cognikit/core.

export const VERSION = '0.1.5';

export type {
  // Primitives
  ID,
  // Message System
  MessageRole,
  Annotation,
  ContentPart,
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
  ReasoningDeltaChunk,
  // Usage & Completion
  CompletionUsage,
  ChatResponse,
  // Request options
  ChatOptions,
  // State Machine Lifecycle
  StreamingState,
  ToolCallState,
} from './types.js';

export { getTextContent } from './content.js';

export type {
  SSEEvent,
  RetryConfig,
  RetryableError,
  StreamPipelineOptions,
  RunChatOptions,
  StreamMiddleware,
  RequestContext,
  RequestTransform,
  Transport,
  TransportRequest,
  WebSocketTransportOptions,
  WebSocketConstructor,
  WebSocketLike,
} from './stream/index.js';
export {
  // SSE parsing
  parseSSEStream,
  // Protocol decoding
  readStreamChunks,
  readStreamChunksWithCallback,
  collectStreamChunks,
  decodeChunk,
  decodeResponse,
  // Retry
  isRetryableError,
  calculateBackoff,
  DEFAULT_RETRY_CONFIG,
  // Full pipeline
  streamChat,
  runChat,
  DEFAULT_TIMEOUT,
  // Transports
  httpTransport,
  webSocketTransport,
  // Middleware
  authMiddleware,
  debugMiddleware,
  // Dedup
  createDedupCache,
  defaultDedupKey,
} from './stream/index.js';

export type {
  ChatMachineContext,
  ChatMachineEvent,
} from './state/index.js';
export { chatMachine } from './state/index.js';
