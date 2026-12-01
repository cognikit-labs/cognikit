# @cognikit/core

**The frontend half of an AI chat, for apps that bring their own backend.** Send the conversation to your server, stream the reply back as typed chunks, and get the finished message — text, tool calls, reasoning, usage. Your backend can be written in anything; it only has to speak the small [CogniKit protocol](../../docs/protocol.md).

```bash
npm install @cognikit/core
```

---

## Features

- **One small protocol** - your backend sends `data: {JSON chunk}` lines; see the [protocol spec](../../docs/protocol.md) with Node and Python examples
- **Typed chunks** - a `StreamChunk` union for text, reasoning, tool calls, tool results, errors, usage and metadata
- **Assembled replies** - `runChat()` returns the complete message, with tool-call arguments joined from deltas
- **Validated input** - off-spec chunks from a backend become clear `error` chunks (naming the missing field), never crashes
- **Robust streaming** - handles packets split anywhere (including inside UTF-8 characters), CRLF, comments, keep-alives; stop closes the connection
- **Retry** - exponential backoff with jitter and `Retry-After`; never retries once output has arrived, so text is never duplicated
- **Multi-turn state** - XState `chatMachine` keeps the conversation for UI bindings
- **Non-streaming mode** - `stream: false` for a plain JSON reply, decoded into the same chunks
- **Middleware and dedup** - hook into requests, chunks and errors; share identical in-flight requests
- **No UI dependencies** - browsers, Node.js, Deno, Cloudflare Workers

---

## Quick Start

```ts
import { runChat } from '@cognikit/core';

const { done, abort } = runChat({
  api: '/api/chat', // your backend
  messages: [{ id: '1', role: 'user', content: 'Tell me a joke' }],
  onChunk(chunk) {
    if (chunk.type === 'text-delta') appendToUI(chunk.textDelta);
  },
});

const reply = await done; // rejects on error
console.log(reply.message.content, reply.usage?.totalTokens);
```

Your backend at `/api/chat` streams back:

```
data: {"type":"text-delta","textDelta":"Why did the"}

data: {"type":"text-delta","textDelta":" scarecrow win an award?"}

data: {"type":"finish","finishReason":"stop"}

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

`content` can also be an array of multi-modal parts instead of a plain string:

```ts
const message: Message = {
  id: '5',
  role: 'user',
  content: [
    { type: 'text', text: 'What is in this image?' },
    { type: 'image', url: 'https://example.com/cat.png' },
  ],
};
```

Use `getTextContent(message)` to extract just the text regardless of which form `content` is in.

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
    case 'reasoning-delta':   return chunk.textDelta;
  }
}
```

### Streaming Pipeline

`runChat` is the primary API - execution starts immediately and callbacks handle the stream:

```ts
import { runChat, authMiddleware, debugMiddleware, createDedupCache } from '@cognikit/core';

const { abort, done } = runChat({
  api: '/api/chat',
  model: 'fast', // passed to your backend as-is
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

Transient failures are retried automatically with exponential backoff + full jitter. Retries only happen before any output has reached you: if the connection drops after text or tool-call chunks were already delivered, the stream ends with an `error` chunk (`code: 'STREAM_INTERRUPTED'`) instead of restarting, so you never receive the same text twice.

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

### Generation Parameters

```ts
runChat({
  api: '/api/chat',
  messages,
  topP: 0.9,
  stop: ['\n\n'],
  presencePenalty: 0.5,
  frequencyPenalty: 0.2,
  seed: 42,
  responseFormat: { type: 'json_object' }, // or { type: 'json_schema', schema }
  toolChoice: 'required', // 'auto' | 'none' | 'required' | { type: 'function', name }
  onChunk(chunk) { /* ... */ },
});
```

### Non-Streaming Mode

Set `stream: false` to get a plain JSON response instead of SSE - `runChat`/`streamChat` yield the exact same `StreamChunk` shapes either way, just delivered in one batch instead of incrementally:

```ts
const { done } = runChat({ api: '/api/chat', messages, stream: false });
const response = await done; // same ChatResponse shape as streaming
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

An XState v5 machine that holds chat state across turns:

```ts
import { chatMachine } from '@cognikit/core';
import { createActor } from 'xstate';

const actor = createActor(chatMachine);
actor.start();

actor.send({ type: 'SEND', messages: [{ id: '1', role: 'user', content: 'Hi' }] });
// state: 'connecting'

actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: 'Hello' } });
// state: 'streaming', context.streamBuffer = 'Hello'

actor.send({ type: 'DONE' });
// state: 'done', context.messages = [user message, assistant reply]

// The actor stays usable for the next turn — pass the full history:
actor.send({
  type: 'SEND',
  messages: [...actor.getSnapshot().context.messages, { id: '2', role: 'user', content: 'More' }],
});
```

While streaming, `context.toolCalls` holds tool calls with their arguments assembled from deltas, and `context.reasoning` holds reasoning blocks with their signatures. On `DONE`, the reply (text, tool calls, reasoning) is appended to `context.messages`.

---

## Connecting Your Own Backend

The full contract is in the [protocol spec](../../docs/protocol.md), with copy-paste backends for Web-standard JS (Next.js, Hono, Bun, Workers), Express and FastAPI. In short:

- **Request:** `POST` JSON with `messages` (the whole conversation) and `stream`, plus any options you set (`model`, `system`, `tools`, `temperature`, …). All keys are camelCase.
- **Streaming response:** `Content-Type: text/event-stream`; each event is `data: <StreamChunk as JSON>`. End with a `finish` chunk.
- **Non-streaming response:** `{ "message": { "content", "toolCalls?", "reasoning?" }, "finishReason?", "usage?" }`.
- **Errors:** an HTTP status before streaming (4xx is not retried; 429/5xx are), or an `error` chunk mid-stream.

### Lower-level APIs

```ts
import { parseSSEStream, readStreamChunks, decodeChunk, decodeResponse } from '@cognikit/core';

// bytes → SSE events
for await (const event of parseSSEStream(response.body!)) console.log(event.data);

// bytes → typed chunks
for await (const chunk of readStreamChunks(response.body!)) handle(chunk);

// one SSE event, or one non-streaming body → chunks
decodeChunk({ event: '', data: '{"type":"text-delta","textDelta":"Hi"}' });
decodeResponse({ message: { content: 'Hi' } });
```

---

## API Reference

### Types

| Export | Description |
|--------|-------------|
| `Message` | Conversation message (id, role, content, toolCalls, toolResults, reasoning) |
| `ContentPart` | A multi-modal `content` part: `text`, `image`, or `file` |
| `getTextContent(message)` | Extract just the text from `content`, whether it's a string or `ContentPart[]` |
| `ToolCall` | Model-requested function invocation |
| `ToolResult` | Result of a tool execution (including `error`, forwarded to the model on failure) |
| `StreamChunk` | Discriminated union of all stream event types, including `reasoning-delta` |
| `ChatOptions` | Configuration for chat requests (generation params, `stream`, etc.) |
| `ChatResponse` | Final result of a completed chat request |

### Streaming

| Export | Description |
|--------|-------------|
| `runChat(options)` | Push-based streaming: onChunk/onFinish/onError callbacks, returns `{ abort, done }` |
| `streamChat(options)` | Pull-based streaming: `for await...of` async iterable, no callbacks |
| `parseSSEStream(stream)` | Parse `ReadableStream<Uint8Array>` into `SSEEvent` objects |
| `readStreamChunks(stream)` | Parse + decode a stream into typed `StreamChunk` objects |
| `collectStreamChunks(stream)` | Collect entire stream into `StreamChunk[]` |
| `decodeChunk(event)` | Decode one SSE event into chunks (validates the protocol) |
| `decodeResponse(body)` | Decode a non-streaming JSON body into chunks |

### Middleware

| Export | Description |
|--------|-------------|
| `StreamMiddleware` | Interface for request/chunk/error interception |
| `authMiddleware(token)` | Adds Bearer authorization header |
| `debugMiddleware(prefix?)` | Logs errors and finishes to the console |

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

---

## Known Limitations

- **A stream that drops after output has arrived is not resumed.** Retries only cover failures before any text or tool-call chunk was delivered; afterwards the stream ends with an `error` chunk, `code: 'STREAM_INTERRUPTED'`. Show the partial reply and let the user retry.
- **`runChat()` and `chatMachine` build a single reply.** If a backend streams several alternatives (chunks with different `index`), their text interleaves. Use `streamChat()` and group by `index` for that.
- **`defaultDedupKey` doesn't account for `tools` or `maxTokens`.** Two concurrent requests differing only in those fields share one in-flight stream.

## Requirements

- **Runtime**: ES2022+ (Node.js >= 18, modern browsers, Deno, Cloudflare Workers)
- **TypeScript**: 5.0+
- **Dependencies**: `xstate` (^5.19.0)

---

## License

MIT © CogniKit contributors
