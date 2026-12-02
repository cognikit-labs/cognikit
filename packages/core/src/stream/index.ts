export type { SSEEvent } from './sse-parser.js';
export { parseSSEStream } from './sse-parser.js';

export {
  readStreamChunks,
  readStreamChunksWithCallback,
  collectStreamChunks,
} from './chunk-decoder.js';

export { decodeChunk, decodeResponse } from './protocol.js';

export type { RetryConfig, RetryableError } from './retry.js';
export {
  isRetryableError,
  calculateBackoff,
  DEFAULT_RETRY_CONFIG,
} from './retry.js';

export type { StreamPipelineOptions, RunChatOptions } from './pipeline.js';
export { streamChat, runChat, DEFAULT_TIMEOUT } from './pipeline.js';

export type { StreamMiddleware, RequestContext, RequestTransform } from '../middleware.js';
export {
  applyRequestMiddleware,
  applyChunkMiddleware,
  applyErrorMiddleware,
  authMiddleware,
  debugMiddleware,
} from '../middleware.js';
export { createDedupCache, defaultDedupKey } from '../dedup.js';
