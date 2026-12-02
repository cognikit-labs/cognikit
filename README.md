<p align="center">
  <h1 align="center">CogniKit</h1>
  <p align="center">
    <strong>The frontend half of AI chat — for apps that bring their own backend</strong>
  </p>
</p>

<p align="center">
  <a href="https://github.com/cognikit-labs/cognikit/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://www.npmjs.com/package/@cognikit/core"><img src="https://img.shields.io/npm/v/%40cognikit%2Fcore?color=blue" alt="npm version" /></a>
  <a href="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml"><img src="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
</p>

> **Early stage.** One package, [`@cognikit/core`](./packages/core), with a React hook at `@cognikit/core/react`. See the [roadmap](./ROADMAP.md).

## What it is

Your frontend sends the conversation to **your backend** — written in any language — which runs whatever model, agent or tools it likes and streams the reply back. API keys and model choice stay on your server. `@cognikit/core` handles the frontend half:

- sends the request and reads the streamed reply (Server-Sent Events)
- speaks one small, documented [protocol](./docs/protocol.md): your backend sends `data: {JSON chunk}` lines
- gives you typed chunks — text, tool calls, reasoning, usage, errors — and the assembled final message
- retries failed requests, supports stopping, and reports off-spec backend output as clear errors

Its main entry has no UI dependencies and runs in browsers, Node.js, Deno and Cloudflare Workers. React apps import `useChat` from `@cognikit/core/react` — same package, no second install.

## Install

```bash
npm install @cognikit/core
```

## Quick start

In React:

```tsx
import { useChat } from '@cognikit/core/react';

function Chat() {
  const { messages, status, send, stop } = useChat({ api: '/api/chat' }); // your backend
  // render messages; call send(text) on submit and stop() while status is 'streaming'
}
```

Without React, get the finished reply:

```ts
import { runChat } from '@cognikit/core';

const { done, abort } = runChat({
  api: '/api/chat', // your backend
  messages: [{ id: '1', role: 'user', content: "What's the weather in Paris?" }],
  onChunk(chunk) {
    if (chunk.type === 'text-delta') appendToUI(chunk.textDelta);
  },
});

const reply = await done;
reply.message.content;   // full text
reply.message.toolCalls; // tool calls, arguments assembled
reply.finishReason;      // 'stop' | 'tool-calls' | 'length' | …
```

Or iterate over the chunks yourself:

```ts
import { streamChat } from '@cognikit/core';

for await (const chunk of streamChat({ api: '/api/chat', messages })) {
  switch (chunk.type) {
    case 'text-delta': appendToUI(chunk.textDelta); break;
    case 'tool-call':  showToolCall(chunk.toolCall); break;
    case 'error':      showError(chunk.error); break;
    case 'finish':     console.log(chunk.finishReason, chunk.usage); break;
  }
}
```

Your backend streams back one JSON chunk per event:

```
data: {"type":"text-delta","textDelta":"Hello!"}

data: {"type":"finish","finishReason":"stop"}
```

The [protocol spec](./docs/protocol.md) has the full request and response format, plus ready-to-use backends for Next.js/Hono/Bun, Express and FastAPI.

## How it works

A request flows through five files in [`packages/core/src`](./packages/core/src). Read them in this order:

```
 streamChat() / runChat()           stream/pipeline.ts
   │  build JSON body, fetch, retry
   ▼
 response bytes ──► SSE events      stream/sse-parser.ts
   │
   ▼
 SSE events ──► StreamChunks        stream/chunk-decoder.ts
   │  (validates each chunk)        stream/protocol.ts
   ▼
 chunks ──► your code               runChat assembles the reply (stream/accumulate.ts)
                                    chatMachine keeps multi-turn UI state (state/chat-machine.ts)
                                    useChat wraps both for React (react/chat-store.ts, react/use-chat.ts)
```

[`types.ts`](./packages/core/src/types.ts) defines `Message` and `StreamChunk`, the vocabulary everything else uses. The rest is optional add-ons: middleware, retry policy, request dedup and `stream: false` decoding. For the full walkthrough — every file, the call chain, tests and where to change what — see the [Codebase Guide](./docs/codebase-guide.md).

## Repository layout

```
packages/core/      @cognikit/core — the library; src/react/ is the @cognikit/core/react hook
apps/reference-backend/  a protocol backend for tests and demos
apps/playground/    a chat page on useChat (pnpm playground:dev)
docs/               protocol spec, architecture notes, decision records (ADRs)
```

## Documentation

- [Codebase guide](./docs/codebase-guide.md) — for maintainers: every file, reading order, the request traced end to end
- [Protocol spec](./docs/protocol.md) — what your backend receives and sends, with examples
- [Core API reference](./packages/core/README.md) — every export and known limitations
- [Roadmap](./ROADMAP.md) — what's planned
- [Contributing](./CONTRIBUTING.md) — setup (`pnpm install && pnpm build && pnpm test`), commit style, changesets

## License

[MIT](./LICENSE)
