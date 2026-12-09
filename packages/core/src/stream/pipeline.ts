/**
 * The request lifecycle: build the body, apply request middleware, fetch,
 * check the status, decode the stream (or JSON body), apply chunk
 * middleware, and retry transient failures. `streamChat()` yields chunks;
 * `runChat()` wraps it and resolves with the finished message.
 */

import { defaultDedupKey } from '../dedup.js';
import { generateId } from '../id.js';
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
  ToolCall,
} from '../types.js';
import {
  accumulateReasoning,
  accumulateToolCall,
  finalizeToolCalls,
  usageFromChunk,
} from './accumulate.js';
import type { ReasoningBlock } from './accumulate.js';
import {
  DEFAULT_RETRY_CONFIG,
  calculateBackoff,
  errorFromException,
  isRetryableError,
  sleep,
} from './retry.js';
import type { RetryConfig, RetryableError } from './retry.js';
import { httpTransport } from './transport.js';
import type { Transport } from './transport.js';
import { defaultWebSocketTransport, isWebSocketUrl } from './websocket.js';

/** `ChatOptions` plus pipeline-only settings. */
export interface StreamPipelineOptions extends ChatOptions {
  /** Pass `false` to disable retries. */
  retry?: RetryConfig | false;
  middleware?: StreamMiddleware[];
  /** Share one in-flight request between identical concurrent calls. */
  dedupCache?: ReturnType<typeof import('../dedup.js').createDedupCache>;
  /** `fetch` implementation for the default HTTP transport (SSR, auth wrappers, tests). Default: the global `fetch`. */
  fetch?: typeof fetch;
  /**
   * How requests reach the backend. Default: HTTP with SSE, or a shared
   * WebSocket when `api` starts with `ws://` or `wss://`. Pass
   * `webSocketTransport({ … })` to configure the WebSocket, or your own.
   */
  transport?: Transport;
}

/** Default for `ChatOptions.timeout`: longest silence from the backend, in ms. */
export const DEFAULT_TIMEOUT = 60_000;

/** Thrown inside the pipeline when the backend stays silent longer than `timeout`. */
function timeoutError(ms: number): Error {
  return Object.assign(new Error(`Timed out: no data from the backend for ${ms} ms`), {
    name: 'TimeoutError',
    code: 'TIMEOUT',
  });
}

/**
 * The request body (CogniKit protocol, see docs/protocol.md). All keys are
 * camelCase, matching the response chunks. Optional fields are omitted
 * when unset; your backend decides what to do with each.
 */
function buildRequestBody(options: StreamPipelineOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {
    messages: options.messages.map(serializeMessage),
    stream: options.stream ?? true,
  };
  const optional = {
    model: options.model,
    system: options.system,
    maxTokens: options.maxTokens,
    temperature: options.temperature,
    topP: options.topP,
    stop: options.stop,
    presencePenalty: options.presencePenalty,
    frequencyPenalty: options.frequencyPenalty,
    seed: options.seed,
    responseFormat: options.responseFormat,
    toolChoice: options.toolChoice,
  };
  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined && value !== '') body[key] = value;
  }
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
  const serialized: Record<string, unknown> = { id: msg.id, role: msg.role, content: msg.content };
  if (msg.createdAt) serialized.createdAt = msg.createdAt.toISOString();
  if (msg.toolCalls?.length) serialized.toolCalls = msg.toolCalls;
  if (msg.toolResults?.length) {
    serialized.toolResults = msg.toolResults.map((tr) => ({
      toolCallId: tr.toolCallId,
      toolName: tr.toolName,
      result: tr.result,
      // An Error serializes to `{}`, so send its name and message explicitly.
      ...(tr.error ? { error: { name: tr.error.name, message: tr.error.message } } : {}),
    }));
  }
  if (msg.reasoning?.length) serialized.reasoning = msg.reasoning;
  if (msg.annotations?.length) serialized.annotations = msg.annotations;
  if (msg.metadata) serialized.metadata = msg.metadata;
  return serialized;
}

function buildHeaders(options: StreamPipelineOptions): Record<string, string> {
  const accept = options.stream === false ? 'application/json' : 'text/event-stream';
  return { 'Content-Type': 'application/json', Accept: accept, ...options.headers };
}

/** Pick the transport: the `transport` option, else WebSocket for ws(s) URLs, else HTTP. */
function resolveTransport(options: StreamPipelineOptions, url: string): Transport {
  if (options.transport) return options.transport;
  if (isWebSocketUrl(url)) return defaultWebSocketTransport();
  return httpTransport(options.fetch);
}

/**
 * One attempt. A per-attempt AbortController combines the caller's signal
 * with the silence timeout; the timer is paused while the consumer handles a
 * chunk, so slow consumers never cause a timeout.
 */
async function* executeRequest(options: StreamPipelineOptions): AsyncGenerator<StreamChunk> {
  const body = buildRequestBody(options);
  const headers = buildHeaders(options);
  const timeoutMs = options.timeout ?? DEFAULT_TIMEOUT;
  const attempt = new AbortController();
  const userSignal = options.abortSignal;

  if (userSignal?.aborted) {
    throw new DOMException('The operation was aborted', 'AbortError');
  }
  const onUserAbort = () => attempt.abort(userSignal?.reason);
  userSignal?.addEventListener('abort', onUserAbort, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const pause = () => clearTimeout(timer);
  const arm = () => {
    pause();
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        attempt.abort(timeoutError(timeoutMs));
      }, timeoutMs);
    }
  };

  const mw = options.middleware;
  let request = {
    url: options.api,
    init: {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      ...(options.credentials ? { credentials: options.credentials } : {}),
    } as RequestInit,
    body,
  };
  if (mw?.length) {
    request = applyRequestMiddleware(mw, request);
  }

  try {
    arm();
    const transport = resolveTransport(options, request.url);
    const chunks = transport.send({ ...request, signal: attempt.signal, onActivity: arm });
    for await (const chunk of chunks) {
      pause();
      yield chunk;
      arm();
    }
  } catch (err) {
    throw timedOut ? timeoutError(timeoutMs) : err;
  } finally {
    pause();
    userSignal?.removeEventListener('abort', onUserAbort);
  }
}

/**
 * Send a chat request and yield its chunks as they arrive. Errors are
 * yielded as `error` chunks; the generator itself does not throw.
 */
export async function* streamChat(options: StreamPipelineOptions): AsyncGenerator<StreamChunk> {
  const retryConfig: RetryConfig | false =
    options.retry === false ? false : { ...DEFAULT_RETRY_CONFIG, ...options.retry };
  const shouldRetry = retryConfig ? (retryConfig.retryOn ?? isRetryableError) : () => false;
  const maxRetries = retryConfig ? (retryConfig.maxRetries ?? DEFAULT_RETRY_CONFIG.maxRetries) : 0;
  const mw = options.middleware;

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
 * Run the request with retries. Retries happen only while nothing but
 * `metadata` has been yielded: a retry restarts from scratch, so retrying
 * after output would repeat it. A failure after output ends the stream with
 * a `STREAM_INTERRUPTED` error chunk instead.
 */
async function* streamCore(
  options: StreamPipelineOptions,
  retryConfig: RetryConfig | false,
  shouldRetry: (e: RetryableError) => boolean,
  maxRetries: number,
  mw: StreamMiddleware[] | undefined,
): AsyncGenerator<StreamChunk> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    // True once any non-metadata chunk from this attempt reached the consumer.
    let yieldedOutput = false;
    try {
      let hadFinish = false;
      let hadError = false;

      for await (let chunk of executeRequest(options)) {
        if (mw?.length) {
          const transformed = applyChunkMiddleware(mw, chunk);
          if (transformed === null) continue; // filtered out
          chunk = transformed;
        }

        if (chunk.type !== 'metadata') yieldedOutput = true;
        yield chunk;

        if (chunk.type === 'finish') hadFinish = true;
        if (chunk.type === 'error') hadError = true;
      }

      // A stream that ends without `finish` is complete — unless it ended with an error.
      if (!hadFinish && !hadError) {
        const finishChunk: FinishChunk = { type: 'finish', finishReason: 'stop' };
        yield finishChunk;
      }

      return;
    } catch (err) {
      if (mw?.length) {
        const recovered = applyErrorMiddleware(
          mw,
          err instanceof Error ? err : new Error(String(err)),
        );
        if (recovered) {
          yield recovered;
        }
      }

      const retryable = errorFromException(err);

      if (options.abortSignal?.aborted) {
        yield { type: 'error', error: 'Request aborted', code: 'ABORTED' };
        return;
      }

      if (yieldedOutput) {
        yield {
          type: 'error',
          error: `Stream interrupted after output was received: ${
            err instanceof Error ? err.message : String(err)
          }`,
          code: 'STREAM_INTERRUPTED',
        };
        return;
      }

      if (
        attempt < maxRetries &&
        retryable.retryable !== false &&
        shouldRetry(retryable) &&
        !options.abortSignal?.aborted
      ) {
        const delay = calculateBackoff(
          attempt,
          retryConfig as Required<Omit<RetryConfig, 'retryOn'>>,
          retryable.retryAfterMs,
        );

        yield {
          type: 'metadata',
          metadata: {
            event: 'retry',
            attempt: attempt + 1,
            maxRetries,
            delay,
            retryAfterMs: retryable.retryAfterMs,
            error: err instanceof Error ? err.message : String(err),
          },
        };

        await sleep(delay, options.abortSignal);
        if (options.abortSignal?.aborted) {
          yield { type: 'error', error: 'Request aborted', code: 'ABORTED' };
          return;
        }
        continue;
      }

      const errorChunk: ErrorChunk = {
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
        code: (err as { code?: unknown })?.code === 'TIMEOUT' ? 'TIMEOUT' : 'STREAM_ERROR',
      };
      yield errorChunk;
      return;
    }
  }
}

/**
 * `streamChat()` options plus callbacks. `runChat()` builds a single reply:
 * with several choices (`n > 1`) their text would interleave — use
 * `streamChat()` and group chunks by `index` for that.
 */
export interface RunChatOptions extends StreamPipelineOptions {
  onChunk?: (chunk: StreamChunk) => void;
  onFinish?: (response: ChatResponse) => void;
  onError?: (error: Error) => void;
}

/**
 * Send a chat request; `done` resolves with the assembled reply (text, tool
 * calls, reasoning, usage) or rejects on error. `abort()` cancels it.
 */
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
  let reasoning: ReasoningBlock[] = [];
  let toolCalls: ToolCall[] = [];

  const done = (async () => {
    try {
      for await (const chunk of streamChat({ ...options, abortSignal: controller.signal })) {
        if (chunk.type === 'error') {
          errorMessage = chunk.error;
        }
        if (chunk.type === 'text-delta') {
          content += chunk.textDelta;
        }
        reasoning = accumulateReasoning(reasoning, chunk);
        toolCalls = accumulateToolCall(toolCalls, chunk);
        if (chunk.type === 'finish') {
          finishReason = chunk.finishReason;
        }
        // A finish without usage must not wipe usage reported separately.
        usage = usageFromChunk(chunk) ?? usage;
        options.onChunk?.(chunk);
      }

      if (errorMessage) {
        throw new Error(errorMessage);
      }

      const response: ChatResponse = {
        id: generateId(),
        message: {
          id: generateId(),
          role: 'assistant',
          content,
          toolCalls: toolCalls.length ? finalizeToolCalls(toolCalls) : undefined,
          reasoning: reasoning.length ? reasoning : undefined,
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
