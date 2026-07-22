// Stream module — SSE parsing, chunk decoding, retry, pipeline, and adapters

export type { SSEEvent } from './sse-parser.js';
export { parseSSEStream } from './sse-parser.js';

export {
  readStreamChunks,
  readStreamChunksWithCallback,
  collectStreamChunks,
} from './chunk-decoder.js';

export type { StreamDecoder } from './adapters/index.js';
export { decodeChunk } from './adapters/index.js';
export { decodeOpenAIChunk } from './adapters/openai.js';
export { decodeAnthropicChunk } from './adapters/anthropic.js';
export { decodeGeminiChunk } from './adapters/gemini.js';
export { decodeCogniKitChunk } from './adapters/cognikit.js';

export type { RetryConfig, RetryableError } from './retry.js';
export {
  isRetryableError,
  calculateBackoff,
  DEFAULT_RETRY_CONFIG,
} from './retry.js';

export type { StreamPipelineOptions, RunChatOptions } from './pipeline.js';
export { streamChat, runChat } from './pipeline.js';

export type { StreamMiddleware, RequestContext, RequestTransform } from '../middleware.js';
export {
  applyRequestMiddleware,
  applyChunkMiddleware,
  applyErrorMiddleware,
  authMiddleware,
  debugMiddleware,
} from '../middleware.js';
export { createDedupCache, defaultDedupKey } from '../dedup.js';
