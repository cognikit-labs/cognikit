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
import { readStreamChunks } from './chunk-decoder.js';
import { decodeResponse } from './protocol.js';
import {
  DEFAULT_RETRY_CONFIG,
  calculateBackoff,
  errorFromException,
  errorFromResponse,
  isRetryableError,
  sleep,
} from './retry.js';
import type { RetryConfig, RetryableError } from './retry.js';

/** `ChatOptions` plus pipeline-only settings. */
export interface StreamPipelineOptions extends ChatOptions {
  /** Pass `false` to disable retries. */
  retry?: RetryConfig | false;
  middleware?: StreamMiddleware[];
  /** Share one in-flight request between identical concurrent calls. */
  dedupCache?: ReturnType<typeof import('../dedup.js').createDedupCache>;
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

async function* executeRequest(options: StreamPipelineOptions): AsyncGenerator<StreamChunk> {
  const body = buildRequestBody(options);
  const headers = buildHeaders(options);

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

  if (options.stream === false) {
    // Same chunks as a stream would give, all at once.
    const json = (await response.json()) as Record<string, unknown>;
    for (const chunk of decodeResponse(json)) {
      yield chunk;
    }
    return;
  }

  if (!response.body) {
    throw new Error('Response body is empty — expected a ReadableStream');
  }

  for await (const chunk of readStreamChunks(response.body, options.abortSignal)) {
    yield chunk;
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

      for await (let chunk of executeRequest(options)) {
        if (mw?.length) {
          const transformed = applyChunkMiddleware(mw, chunk);
          if (transformed === null) continue; // filtered out
          chunk = transformed;
        }

        if (chunk.type !== 'metadata') yieldedOutput = true;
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
