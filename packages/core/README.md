# @cognikit/core

**The frontend half of an AI chat, for apps that bring their own backend.** Send the conversation to your server, stream the reply back as typed chunks, and get the finished message — text, tool calls, reasoning, usage. Your backend can be written in anything; it only has to speak the small [CogniKit protocol](../../docs/protocol.md).

```bash
npm install @cognikit/core
```

React apps get the `useChat` hook from the same package — see [React](#react):

```ts
import { useChat } from '@cognikit/core/react';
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
- **React hook** - `useChat` from `@cognikit/core/react`: messages, status, stop, retry, tool calls (React 18 and 19)
- **Voice agents** - `useVoice` connects the browser to your voice agent over WebSocket or WebRTC: microphone, agent audio, transcript, tool calls, reconnects (see [Voice](#voice))
- **No UI dependencies in the main entry** - browsers, Node.js, Deno, Cloudflare Workers; React is only loaded by `@cognikit/core/react`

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

### Timeouts, Cancelling and Connection Options

```ts
const controller = new AbortController();

runChat({
  api: 'https://api.example.com/chat',
  messages,
  abortSignal: controller.signal, // or use the returned abort()
  timeout: 30_000,                // longest silence from the backend; default 60_000, 0 = none
  credentials: 'include',         // send cookies to a backend on another origin
  fetch: myFetch,                 // custom fetch (SSR, auth wrappers, tests)
});
```

- **Timeout** counts silence, not total time: waiting for the response and every gap between bytes. A backend can send `: keep-alive` comments during long pauses (e.g. a slow tool). If it fires before any output, the request is retried; after output, the stream ends with `STREAM_INTERRUPTED`.
- **Cancelling** — `abort()` or the signal — closes the connection immediately, including during a retry wait, and ends the stream with an `error` chunk, `code: 'ABORTED'`.

Error codes you'll see in `error` chunks: `STREAM_ERROR` (request failed after retries), `TIMEOUT` (backend silent, retries exhausted), `STREAM_INTERRUPTED` (failed after output), `ABORTED`, `PARSE_ERROR` / `INVALID_CHUNK` (backend broke the protocol), plus any code your backend sends.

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

## React

`useChat` lives at `@cognikit/core/react` — same package, no second install. React (18 or 19) is an optional peer dependency: only this subpath imports it, so non-React users of `@cognikit/core` never load it.

```tsx
import { useChat } from '@cognikit/core/react';

function Chat() {
  const { messages, status, error, send, stop, retry } = useChat({ api: '/api/chat' });
  const busy = status === 'connecting' || status === 'streaming';

  return (
    <>
      {messages.map((m) => (
        <p key={m.id}>
          <b>{m.role}:</b> {typeof m.content === 'string' ? m.content : ''}
        </p>
      ))}
      {error && <p>Error: {error} <button onClick={retry}>Retry</button></p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem('text') as HTMLInputElement;
          send(input.value);
          input.value = '';
        }}
      >
        <input name="text" />
        {busy ? <button type="button" onClick={stop}>Stop</button> : <button>Send</button>}
      </form>
    </>
  );
}
```

### What `useChat` returns

| Field | Description |
|---|---|
| `messages` | The conversation. While a reply streams (and after it fails or is stopped) it includes that reply, with a stable `id`. |
| `status` | `'idle'`, `'connecting'`, `'streaming'`, `'done'`, `'error'` or `'aborted'` |
| `error` | The error message when `status` is `'error'`, else `null` |
| `usage` | Token usage of the last reply, if the backend sent it |
| `pendingToolCalls` | Tool calls of the last reply still waiting for `addToolResult` |
| `send(content)` | Add a user message (text or `ContentPart[]`) and stream the reply. Ignored while busy. |
| `stop()` | Abort the request; the partial reply stays visible |
| `retry()` | Re-send the last request — after an error or stop, or to regenerate a finished reply |
| `addToolResult(toolCallId, result)` | Answer a pending tool call; the chat continues once all calls are answered |
| `setMessages(messages)` | Replace the conversation (load saved history, edit) |
| `reset()` | Clear the conversation |

### Options

All `streamChat()` options work (`api`, `headers`, `credentials`, `timeout`, `retry`, `middleware`, `fetch`, `model`, `tools`, …), plus:

| Option | Description |
|---|---|
| `initialMessages` | Conversation to start with |
| `onToolCall({ toolCall })` | Run a tool in the browser. Return the result to answer automatically, or `undefined` to leave it for `addToolResult` (e.g. to ask the user first). A thrown error is sent back as the tool's error. |
| `maxSteps` | How many times one `send` may continue automatically after tool calls (default 5) |
| `onFinish(message)` | Each completed assistant reply |
| `onError(error)` | A failed request (not a stop); `error.code` holds the chunk's error code |

Options may change between renders — each request uses the latest. A request still running when the component unmounts is aborted. The hook works with server-side rendering (it renders its initial state).

### Tool calls

```tsx
const chat = useChat({
  api: '/api/chat',
  onToolCall: async ({ toolCall }) => {
    if (toolCall.function.name === 'get_location') return await getBrowserLocation();
    return undefined; // other tools wait for the user
  },
});

// Ask the user before running the rest:
chat.pendingToolCalls.map((call) => (
  <button key={call.id} onClick={() => chat.addToolResult(call.id, runTool(call))}>
    Allow {call.function.name}
  </button>
));
```

When the backend finishes a reply with tool calls, `useChat` sends their results back as one `tool` message and streams the next reply.

---

### WebSocket

If your backend already speaks WebSocket, point `api` at a `ws://` or `wss://` URL. Everything else — `useChat`, retries, timeouts, stop, tool calls — works the same:

```ts
useChat({ api: 'wss://api.example.com/chat' });
```

Requests share one socket per URL and are matched to replies by `requestId`; stop sends a `cancel` frame. The message format is in the [protocol spec](../../docs/protocol.md#5-websocket). To configure the socket, or to adapt a socket API with its own message shapes, pass a transport — create it once so requests share the connection:

```ts
import { webSocketTransport } from '@cognikit/core';

const transport = webSocketTransport({
  url: () => `wss://api.example.com/chat?token=${getToken()}`, // browsers can't send headers on a WebSocket
  encode: ({ requestId, body }) => JSON.stringify({ action: 'ask', id: requestId, history: body.messages }),
  decode: (message) => toCogniKitChunks(message),               // your messages → StreamChunk[]
  idleTimeout: 30_000,                                          // close after 30 s with nothing in flight
});

useChat({ api: 'wss://api.example.com/chat', transport });
```

The default transport is HTTP with SSE (`httpTransport`); `transport` also accepts your own implementation of the `Transport` interface. On Node 18–20, which have no global `WebSocket`, pass one: `webSocketTransport({ WebSocket })` from the `ws` package. HTTP-only options (`headers`, `credentials`, `fetch`, `stream: false`) don't apply to WebSockets.

## Voice

`useVoice` connects a page to **your voice agent backend** — whatever runs your speech-to-text, model and text-to-speech. CogniKit handles the browser side: the microphone, playing the agent's audio, the transcript, tool calls the agent asks the page to run, and reconnecting after a drop. The backend speaks the [voice protocol](../../docs/voice-protocol.md): JSON events plus PCM audio over WebSocket (`ws://`, `wss://`), or WebRTC with an SDP offer POSTed to an `http(s)://` URL.

```tsx
import { useVoice } from '@cognikit/core/react';

function Interview() {
  const voice = useVoice({
    // Runs before every connection (and reconnect): create a backend session, return its URL.
    url: async () => {
      const { wsUrl, token } = await createVoiceSession();
      return `${wsUrl}?token=${encodeURIComponent(token)}`;
    },
    micMode: 'push-to-talk',
    // After every `ready`: tell the agent what is on screen.
    onReady: ({ sendMessage }) => sendMessage({ type: 'screen', question: currentQuestion }),
    // The agent asks the page to act; the return value goes back as the tool result.
    onToolCall: async ({ toolCall }) => saveAnswer(JSON.parse(toolCall.function.arguments)),
    onMessage: (data) => console.log('from the agent', data),
    onEnd: (end) => console.log('call ended by', end.by),
  });

  return (
    <>
      <button onClick={voice.status === 'connected' ? voice.disconnect : voice.connect}>
        {voice.status === 'connected' ? 'End call' : 'Start call'}
      </button>
      <button onClick={() => voice.setMicEnabled(!voice.micEnabled)}>
        {voice.micEnabled ? 'Listening…' : 'Tap to talk'}
      </button>
      {voice.transcript.map((turn) => (
        <p key={turn.id}>{turn.role}: {turn.text}</p>
      ))}
    </>
  );
}
```

Call `connect()` from a click: browsers only allow audio after a user gesture. It asks for the microphone first; if that is refused, `status` becomes `error` with code `MIC_DENIED` (pass `microphone: false` for a text-and-listen call).

### What `useVoice` returns

| Field | Meaning |
|---|---|
| `status` | `idle`, `connecting`, `connected`, `reconnecting`, `ended` or `error` |
| `agentState` | While connected: `listening`, `thinking` or `speaking` |
| `transcript` | `{ id, role: 'user' \| 'agent', text, final }[]` — interim speech and agent sentences merged into turns, kept across reconnects |
| `micEnabled` | Whether the microphone is sent |
| `error` | Why the call failed (`status === 'error'`) |
| `end` | How it ended: `{ by: 'agent' \| 'user' \| 'connection', reason? }` |
| `pendingToolCalls` | Tool calls `onToolCall` left for `addToolResult` |
| `connect()`, `disconnect()` | Start and end the call |
| `setMicEnabled(on)` | Mute and unmute (tap to talk) |
| `sendMessage(data)`, `sendText(text)` | App-defined data; typed input the agent treats like speech. Return `false` when not connected |
| `addToolResult(id, result)` | Answer a pending tool call |

### Options

| Option | Default | Meaning |
|---|---|---|
| `url` | — | A URL, or a function returning one (sync or async), called before every connection |
| `micMode` | `'open'` | `'push-to-talk'`: starts muted, mutes again whenever the agent starts speaking |
| `microphone` | `true` | `false` for no microphone, or a function returning your own `MediaStream` |
| `reconnect` | `{ attempts: 3, delays: [1000, 3000, 10000] }` | After a drop without `end`; `false` to turn off |
| `readyTimeout` | `15000` | A try that doesn't reach `ready` in time counts as failed |
| `metadata` | — | Sent in every `start` event |
| `headers` | — | Headers for the WebRTC offer request |
| `transport`, `audio` | by URL; Web Audio | Custom or configured transport (`webSocketVoiceTransport`, `webRtcVoiceTransport`); audio I/O for WebSocket calls |
| `onReady`, `onToolCall`, `onMessage`, `onEvent`, `onEnd`, `onError` | — | Callbacks; the latest ones are always used |

Outside React, `createVoiceSession(() => options)` from `@cognikit/core/voice` gives the same state and actions with `subscribe`/`getSnapshot`.

## Connecting Your Own Backend

The full contract is in the [protocol spec](../../docs/protocol.md), with copy-paste backends for Web-standard JS (Next.js, Hono, Bun, Workers), Express and FastAPI. In short:

- **Request:** `POST` JSON with `messages` (the whole conversation) and `stream`, plus any options you set (`model`, `system`, `tools`, `temperature`, …). All keys are camelCase.
- **Streaming response:** `Content-Type: text/event-stream`; each event is `data: <StreamChunk as JSON>`. End with a `finish` chunk.
- **Non-streaming response:** `{ "message": { "content", "toolCalls?", "reasoning?" }, "finishReason?", "usage?" }`.
- **Errors:** an HTTP status before streaming (4xx is not retried; 429/5xx are), or an `error` chunk mid-stream.
- **WebSocket instead of HTTP:** the same JSON, one message per frame, tagged with `requestId` — see [WebSocket](#websocket).
- **Voice agents:** a separate, call-shaped protocol — see the [voice protocol](../../docs/voice-protocol.md).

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
| `DEFAULT_TIMEOUT` | Default `timeout` (60000 ms of backend silence) |
| `parseSSEStream(stream)` | Parse `ReadableStream<Uint8Array>` into `SSEEvent` objects |
| `readStreamChunks(stream)` | Parse + decode a stream into typed `StreamChunk` objects |
| `collectStreamChunks(stream)` | Collect entire stream into `StreamChunk[]` |
| `decodeChunk(event)` | Decode one SSE event into chunks (validates the protocol) |
| `decodeResponse(body)` | Decode a non-streaming JSON body into chunks |

### Transports

| Export | Description |
|--------|-------------|
| `webSocketTransport(options?)` | WebSocket transport: shared socket, `requestId` matching, `cancel` on stop; `url`, `protocols`, `WebSocket`, `encode`, `decode`, `idleTimeout` |
| `httpTransport(fetch?)` | The default transport: POST + SSE, or one JSON body for `stream: false` |
| `Transport`, `TransportRequest` | Interface for a custom transport (`send(request)` yields chunks) |
| `WebSocketTransportOptions`, `WebSocketConstructor`, `WebSocketLike` | WebSocket transport types |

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

### React (`@cognikit/core/react`)

| Export | Description |
|--------|-------------|
| `useChat(options)` | Chat state and actions for a React component (see [React](#react)) |
| `UseChatOptions`, `UseChatHelpers`, `ChatSnapshot`, `ChatStatus` | Its types |
| `useVoice(options)` | A voice call with your voice agent (see [Voice](#voice)) |
| `UseVoiceHelpers`, `VoiceOptions`, `VoiceSnapshot`, `VoiceStatus`, `VoiceTurn`, `VoiceEnd`, `AgentState` | Its types |

### Voice (`@cognikit/core/voice`)

| Export | Description |
|--------|-------------|
| `createVoiceSession(getOptions)` | The framework-free session behind `useVoice` |
| `webSocketVoiceTransport(options?)` | Voice over WebSocket; `encode`/`decode` adapt a backend with its own JSON messages; `decodeFrame`/`encodeAudio` adapt another wire format (e.g. protobuf), see the voice protocol's section 7 |
| `webRtcVoiceTransport(options?)` | Voice over WebRTC: `iceServers`, `fetch`, `playAudio` |
| `createBrowserAudio()`, `VoiceAudio` | Web Audio microphone capture (16 kHz PCM16) and playback; the interface to replace it |
| `decodeVoiceEvent`, `decodeVoiceMessage` | Validate agent events (`INVALID_EVENT`, `PARSE_ERROR`) |
| `floatToPcm16`, `pcm16ToFloat`, `createResampler` | Audio helpers |

---

## Known Limitations

- **A stream that drops after output has arrived is not resumed.** Retries only cover failures before any text or tool-call chunk was delivered; afterwards the stream ends with an `error` chunk, `code: 'STREAM_INTERRUPTED'`. Show the partial reply and let the user retry.
- **`runChat()` and `chatMachine` build a single reply.** If a backend streams several alternatives (chunks with different `index`), their text interleaves. Use `streamChat()` and group by `index` for that.
- **A WebSocket that drops is not resumed either.** A close before output is retried on a new connection; after output it ends the reply with `STREAM_INTERRUPTED`, like HTTP.
- **Voice over WebSocket sends raw PCM16 only** (no Opus), and its echo cancellation depends on the browser; prefer push-to-talk, or WebRTC for hands-free calls.
- **A voice call that drops is resumed as a new connection**, not mid-utterance: the app re-sends its state in `onReady`.
- **`defaultDedupKey` doesn't account for `tools` or `maxTokens`.** Two concurrent requests differing only in those fields share one in-flight stream.

## Requirements

- **Runtime**: ES2022+ (Node.js >= 18, modern browsers, Deno, Cloudflare Workers)
- **TypeScript**: 5.0+
- **Dependencies**: `xstate` (^5.19.0)
- **React** (only for `@cognikit/core/react`): 18 or 19, optional peer dependency

---

## License

MIT © CogniKit contributors
