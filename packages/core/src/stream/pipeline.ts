/**
 * Streaming pipeline — the complete request lifecycle.
 *
 * Orchestrates the full streaming flow:
 *   1. Build the HTTP request (headers, body, auth, signal)
 *   2. Execute fetch with automatic retry + backoff
 *   3. Validate the response
 *   4. Pipe the ReadableStream through the SSE parser / chunk decoder
 *   5. Apply middleware for request/chunk/error interception
 *   6. Deduplicate concurrent identical requests
 */

import { defaultDedupKey } from '../dedup.js';
import {
  applyChunkMiddleware,
  applyErrorMiddleware,
  applyRequestMiddleware,
} from '../middleware.js';
import type { StreamMiddleware } from '../middleware.js';
import type {
  ChatOptions,
  ChatResponse,
  CompletionUsage,
  ErrorChunk,
  FinishChunk,
  Message,
  StreamChunk,
  ToolDefinition,
} from '../types.js';
import { readStreamChunks } from './chunk-decoder.js';
import {
  DEFAULT_RETRY_CONFIG,
  calculateBackoff,
  errorFromException,
  errorFromResponse,
  isRetryableError,
  sleep,
} from './retry.js';
import type { RetryConfig, RetryableError } from './retry.js';

// ---------------------------------------------------------------------------
// Pipeline options (extends ChatOptions with optional retry config)
// ---------------------------------------------------------------------------

/** Full streaming pipeline configuration. */
export interface StreamPipelineOptions extends ChatOptions {
  /** Retry configuration for transient failures. Pass `false` to disable. */
  retry?: RetryConfig | false;
  /** Middleware to intercept requests, chunks, and errors. */
  middleware?: StreamMiddleware[];
  /** Dedup cache for preventing duplicate concurrent requests. */
  dedupCache?: ReturnType<typeof import('../dedup.js').createDedupCache>;
}

// ---------------------------------------------------------------------------
// Request building
// ---------------------------------------------------------------------------

function buildRequestBody(options: StreamPipelineOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {
    messages: options.messages.map(serializeMessage),
    stream: true,
  };
  if (options.model) body.model = options.model;
  if (options.system) body.system = options.system;
  if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens;
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.tools?.length) {
    body.tools = options.tools.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
  }
  return body;
}

function serializeMessage(msg: Message): Record<string, unknown> {
  const serialized: Record<string, unknown> = { role: msg.role, content: msg.content };
  if (msg.toolCalls?.length) serialized.tool_calls = msg.toolCalls;
  if (msg.toolResults?.length) {
    serialized.tool_results = msg.toolResults.map((tr) => ({
      tool_call_id: tr.toolCallId,
      tool_name: tr.toolName,
      result: tr.result,
    }));
  }
  if (msg.metadata) serialized.metadata = msg.metadata;
  return serialized;
}

function buildHeaders(options: StreamPipelineOptions): Record<string, string> {
  return { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...options.headers };
}

// ---------------------------------------------------------------------------
// Response validation
// ---------------------------------------------------------------------------

async function validateResponse(response: Response): Promise<void> {
  if (response.ok) return;
  const body = await response.text().catch(() => '<unreadable>');
  if (response.status >= 400 && response.status < 500 && response.status !== 429) {
    throw Object.assign(
      new Error(`HTTP ${response.status}: ${response.statusText} — ${body.slice(0, 200)}`),
      { status: response.status, retryable: false },
    );
  }
  throw errorFromResponse(response, body);
}

// ---------------------------------------------------------------------------
// Pipeline execution (internal, no retry)
// ---------------------------------------------------------------------------

async function* executeRequest(options: StreamPipelineOptions): AsyncGenerator<StreamChunk> {
  const body = buildRequestBody(options);
  const headers = buildHeaders(options);

  // Apply request middleware before fetch
  const mw = options.middleware;
  let api = options.api;
  let init: RequestInit = {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: options.abortSignal,
  };

  if (mw?.length) {
    const result = applyRequestMiddleware(mw, { url: api, init, body });
    api = result.url;
    init = result.init;
  }

  if (options.abortSignal?.aborted) {
    throw new DOMException('The operation was aborted', 'AbortError');
  }

  const response = await fetch(api, init);
  await validateResponse(response);

  if (!response.body) {
    throw new Error('Response body is empty — expected a ReadableStream');
  }

  for await (const chunk of readStreamChunks(response.body, options.abortSignal)) {
    yield chunk;
  }
}

// ---------------------------------------------------------------------------
// Public API: streamChat
// ---------------------------------------------------------------------------

export async function* streamChat(options: StreamPipelineOptions): AsyncGenerator<StreamChunk> {
  const retryConfig: RetryConfig | false =
    options.retry === false ? false : { ...DEFAULT_RETRY_CONFIG, ...options.retry };
  const shouldRetry = retryConfig ? (retryConfig.retryOn ?? isRetryableError) : () => false;
  const maxRetries = retryConfig ? (retryConfig.maxRetries ?? DEFAULT_RETRY_CONFIG.maxRetries) : 0;
  const mw = options.middleware;

  // Deduplication: if a cache is provided, delegate to it
  if (options.dedupCache) {
    const key = defaultDedupKey(options);
    yield* options.dedupCache.deduplicate(key, () =>
      streamCore(options, retryConfig, shouldRetry, maxRetries, mw),
    );
    return;
  }

  yield* streamCore(options, retryConfig, shouldRetry, maxRetries, mw);
}

/**
 * Core streaming logic (extracted so dedup can delegate to it).
 */
async function* streamCore(
  options: StreamPipelineOptions,
  retryConfig: RetryConfig | false,
  shouldRetry: (e: RetryableError) => boolean,
  maxRetries: number,
  mw: StreamMiddleware[] | undefined,
): AsyncGenerator<StreamChunk> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let hadFinish = false;

      for await (let chunk of executeRequest(options)) {
        // Apply chunk middleware
        if (mw?.length) {
          const transformed = applyChunkMiddleware(mw, chunk);
          if (transformed === null) continue; // filtered out
          chunk = transformed;
        }

        yield chunk;

        if (chunk.type === 'finish') {
          hadFinish = true;
        }
      }

      if (!hadFinish) {
        const finishChunk: FinishChunk = { type: 'finish', finishReason: 'stop' };
        yield finishChunk;
      }

      return;
    } catch (err) {
      // Apply error middleware
      if (mw?.length) {
        const recovered = applyErrorMiddleware(
          mw,
          err instanceof Error ? err : new Error(String(err)),
        );
        if (recovered) {
          yield recovered;
        }
      }

      const retryable = errorFromException(err) as RetryableError & { retryable?: boolean };

      if (
        attempt < maxRetries &&
        retryable.retryable !== false &&
        shouldRetry(retryable) &&
        !options.abortSignal?.aborted
      ) {
        const delay = calculateBackoff(
          attempt,
          retryConfig as Required<Omit<RetryConfig, 'retryOn'>>,
        );

        yield {
          type: 'metadata',
          metadata: {
            event: 'retry',
            attempt: attempt + 1,
            maxRetries,
            delay,
            error: err instanceof Error ? err.message : String(err),
          },
        };

        await sleep(delay);
        if (options.abortSignal?.aborted) {
          yield { type: 'error', error: 'Request aborted', code: 'ABORTED' };
          return;
        }
        continue;
      }

      const errorChunk: ErrorChunk = {
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
        code: 'STREAM_ERROR',
      };
      yield errorChunk;
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Public API: runChat (push-based)
// ---------------------------------------------------------------------------

export interface RunChatOptions {
  api: string;
  model?: string;
  messages: Message[];
  tools?: ToolDefinition[];
  system?: string;
  maxTokens?: number;
  temperature?: number;
  headers?: Record<string, string>;
  retry?: RetryConfig | false;
  middleware?: StreamMiddleware[];
  dedupCache?: ReturnType<typeof import('../dedup.js').createDedupCache>;
  abortSignal?: AbortSignal;
  onChunk?: (chunk: StreamChunk) => void;
  onFinish?: (response: ChatResponse) => void;
  onError?: (error: Error) => void;
}

export function runChat(options: RunChatOptions): {
  abort: () => void;
  done: Promise<ChatResponse>;
} {
  const controller = new AbortController();

  if (options.abortSignal?.aborted) {
    controller.abort();
  }

  options.abortSignal?.addEventListener('abort', () => controller.abort(), { once: true });

  let content = '';
  let finishReason: FinishChunk['finishReason'] = 'stop';
  let usage: CompletionUsage | undefined;
  let errorMessage: string | undefined;

  const done = (async () => {
    try {
      for await (const chunk of streamChat({
        api: options.api,
        model: options.model,
        messages: options.messages,
        tools: options.tools,
        system: options.system,
        maxTokens: options.maxTokens,
        temperature: options.temperature,
        headers: options.headers,
        abortSignal: controller.signal,
        retry: options.retry,
        middleware: options.middleware,
        dedupCache: options.dedupCache,
      })) {
        if (chunk.type === 'error') {
          errorMessage = chunk.error;
        }
        if (chunk.type === 'text-delta') {
          content += chunk.textDelta;
        }
        if (chunk.type === 'finish') {
          finishReason = chunk.finishReason;
          usage = chunk.usage;
        }
        options.onChunk?.(chunk);
      }

      if (errorMessage) {
        throw new Error(errorMessage);
      }

      const response: ChatResponse = {
        id: crypto.randomUUID(),
        message: {
          id: crypto.randomUUID(),
          role: 'assistant',
          content,
        },
        finishReason,
        usage,
      };
      options.onFinish?.(response);
      return response;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      options.onError?.(error);
      throw error;
    }
  })();

  return { abort: () => controller.abort(), done };
}
