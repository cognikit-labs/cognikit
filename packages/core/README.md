# @cognikit/core

**Framework-agnostic runtime for AI streaming.** Types, streaming pipeline, state machines, and utilities — everything you need to talk to LLM APIs from any JavaScript environment.

```bash
npm install @cognikit/core
# or
pnpm add @cognikit/core
```

---

## Features

- **Typed streaming protocol** — 7-way discriminated union (`StreamChunk`) for text, tool calls, results, errors, and metadata
- **SSE parser** — Incremental, handles partial chunks, CR/LF/CRLF, comments, and missing terminators
- **Streaming pipeline** — Full request lifecycle: fetch → parse → retry → middleware → dedup
- **Automatic retry** — Exponential backoff with full jitter, configurable predicates
- **Middleware system** — Intercept and transform requests, chunks, and errors
- **Request deduplication** — In-flight caching prevents duplicate API calls
- **State machines** — XState v5 machines for chat and stream lifecycles
- **Zero UI dependencies** — Runs in Node.js, Deno, Cloudflare Workers, browsers, anywhere

---

## Quick Start

```ts
import { runChat, authMiddleware } from '@cognikit/core';

runChat({
  api: 'https://api.openai.com/v1/chat/completions',
  model: 'gpt-4o',
  messages: [{ id: '1', role: 'user', content: 'Tell me a joke' }],
  middleware: [authMiddleware(`Bearer ${process.env.OPENAI_API_KEY}`)],
  onChunk(chunk) {
    if (chunk.type === 'text-delta') process.stdout.write(chunk.textDelta);
    if (chunk.type === 'error') console.error(chunk.error);
  },
  onFinish(response) {
    console.log(`\nDone. Tokens: ${response.usage?.totalTokens}`);
  },
  onError(error) {
    console.error('Request failed:', error.message);
  },
});
```

---

## Core Concepts

### Messages

```ts
import type { Message } from '@cognikit/core';

const messages: Message[] = [
  { id: '1', role: 'system', content: 'You are a helpful assistant.' },
  { id: '2', role: 'user', content: 'What is the weather in London?' },
  { id: '3', role: 'assistant', content: '', toolCalls: [{ ... }] },
  { id: '4', role: 'tool', content: '', toolResults: [{ ... }] },
];
```

### Stream Chunks

Every chunk is a member of the `StreamChunk` discriminated union. Switch on `type` for full exhaustiveness:

```ts
import type { StreamChunk } from '@cognikit/core';

function handleChunk(chunk: StreamChunk) {
  switch (chunk.type) {
    case 'text-delta':        return chunk.textDelta;
    case 'tool-call-delta':   return chunk.delta;
    case 'tool-call':         return chunk.toolCall;
    case 'tool-result':       return chunk.toolResult;
    case 'error':             return chunk.error;
    case 'finish':            return chunk.finishReason;
    case 'metadata':          return chunk.metadata;
  }
}
```

### Streaming Pipeline

`runChat` is the primary API — execution starts immediately and callbacks handle the stream:

```ts
import { runChat, authMiddleware, debugMiddleware, createDedupCache } from '@cognikit/core';

const { abort, done } = runChat({
  api: '/api/chat',
  model: 'gpt-4o',
  messages,
  temperature: 0.7,
  maxTokens: 1000,
  headers: { 'X-Request-ID': crypto.randomUUID() },
  middleware: [authMiddleware(token), debugMiddleware()],
  retry: { maxRetries: 3, initialDelay: 1000 },
  dedupCache: createDedupCache(),
  onChunk(chunk) {
    console.log('Chunk:', chunk.type);
  },
  onFinish(response) {
    console.log('Complete:', response.message.content);
    console.log('Tokens:', response.usage?.totalTokens);
  },
  onError(error) {
    console.error('Failed:', error.message);
  },
});

// Cancel mid-stream
abort();

// Wait for completion
await done;
```

For low-level control without callbacks, use `streamChat` as a pull-based async iterable:

```ts
import { streamChat } from '@cognikit/core';

for await (const chunk of streamChat({ api: '/api/chat', messages })) {
  if (chunk.type === 'text-delta') appendToUI(chunk.textDelta);
  if (chunk.type === 'finish') console.log('Done:', chunk.finishReason);
}
```

### Middleware

Plug into the request/response lifecycle without modifying the pipeline:

```ts
import type { StreamMiddleware } from '@cognikit/core';

const loggingMiddleware: StreamMiddleware = {
  name: 'logger',
  transformRequest(ctx) {
    console.log('Sending to:', ctx.url);
  },
  transformChunk(chunk) {
    if (chunk.type === 'metadata') return null; // filter out metadata
  },
  onError(error) {
    return { type: 'error', error: `Recovered: ${error.message}` };
  },
};
```

Built-in middleware: `authMiddleware(token)` and `debugMiddleware(prefix)`.

### Retry

Transient failures are retried automatically with exponential backoff + full jitter:

```ts
import { runChat, isRetryableError } from '@cognikit/core';

runChat({
  api: '/api/chat',
  messages,
  retry: {
    maxRetries: 5,
    initialDelay: 500,  // ms
    maxDelay: 10_000,   // cap at 10s
    backoffFactor: 2,
    retryOn(error) {
      return isRetryableError(error) || error.status === 403; // custom logic
    },
  },
  onChunk(chunk) { /* ... */ },
});
```

### Request Deduplication

Prevent duplicate API calls when two parts of your app send identical requests simultaneously:

```ts
import { runChat, createDedupCache } from '@cognikit/core';

const dedup = createDedupCache();

// Both calls with the same key share a single network request
await Promise.all([
  runChat({ api: '/chat', messages, dedupCache: dedup }).done,
  runChat({ api: '/chat', messages, dedupCache: dedup }).done,
]);
```

### State Machines

XState v5 machines for predictable state management:

```ts
import { chatMachine, streamMachine } from '@cognikit/core';
import { createActor } from 'xstate';

const actor = createActor(chatMachine);
actor.start();

actor.send({ type: 'SEND', messages: [{ id: '1', role: 'user', content: 'Hi' }] });
// state: 'connecting'

actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: 'Hello' } });
// state: 'streaming', context.streamBuffer = 'Hello'

actor.send({ type: 'DONE' });
// state: 'done'
```

---

## Low-Level APIs

### SSE Parser

Parse raw `ReadableStream` bytes into SSE events:

```ts
import { parseSSEStream } from '@cognikit/core';

const response = await fetch('https://api.example.com/stream');
for await (const event of parseSSEStream(response.body!)) {
  console.log(event.event, event.data);
}
```

### Chunk Decoder

Map SSE events to typed `StreamChunk` objects:

```ts
import { readStreamChunks, collectStreamChunks } from '@cognikit/core';

for await (const chunk of readStreamChunks(response.body!)) {
  // typed StreamChunk — switch on chunk.type
}

const allChunks = await collectStreamChunks(response.body!);
```

---

## API Reference

### Types

| Export | Description |
|--------|-------------|
| `Message` | Conversation message (id, role, content, toolCalls, toolResults) |
| `ToolCall` | Model-requested function invocation |
| `ToolResult` | Result of a tool execution |
| `StreamChunk` | 7-way discriminated union of all stream event types |
| `ChatOptions` | Configuration for streaming chat requests |
| `Provider` | Protocol-agnostic API endpoint config |
| `ChatResponse` | Final result of a completed chat request |

### Streaming

| Export | Description |
|--------|-------------|
| `runChat(options)` | Push-based streaming: onChunk/onFinish/onError callbacks, returns `{ abort, done }` |
| `streamChat(options)` | Pull-based streaming: `for await...of` async iterable, no callbacks |
| `parseSSEStream(stream)` | Parse `ReadableStream<Uint8Array>` into `SSEEvent` objects |
| `readStreamChunks(stream)` | Parse + decode a stream into typed `StreamChunk` objects |
| `collectStreamChunks(stream)` | Collect entire stream into `StreamChunk[]` |

### Middleware

| Export | Description |
|--------|-------------|
| `StreamMiddleware` | Interface for request/chunk/error interception |
| `authMiddleware(token)` | Adds Bearer authorization header |
| `debugMiddleware(prefix?)` | Logs every chunk to console |

### Retry

| Export | Description |
|--------|-------------|
| `RetryConfig` | Configuration (maxRetries, delays, backoff factor, predicate) |
| `isRetryableError(error)` | Default predicate: network errors, 429, 5xx |
| `calculateBackoff(attempt, config)` | Exponential backoff with full jitter |
| `DEFAULT_RETRY_CONFIG` | Sensible defaults (3 retries, 1s initial, 30s cap) |

### Deduplication

| Export | Description |
|--------|-------------|
| `createDedupCache()` | Creates a dedup cache for preventing duplicate requests |
| `defaultDedupKey(options)` | Generates a cache key from request options |

### State Machines

| Export | Description |
|--------|-------------|
| `chatMachine` | XState v5 machine: idle → connecting → streaming → done/error/aborted |
| `streamMachine` | XState v5 machine for raw streaming lifecycle |

---

## Requirements

- **Runtime**: ES2022+ (Node.js >= 18, modern browsers, Deno, Cloudflare Workers)
- **TypeScript**: 5.0+
- **Dependencies**: `xstate` (^5.19.0)

---

## License

MIT © CogniKit contributors
