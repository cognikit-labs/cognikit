<p align="center">
  <h1 align="center">CogniKit</h1>
  <p align="center">
    <strong>Streaming chat primitives for AI frontends</strong>
  </p>
</p>

<p align="center">
  <a href="https://github.com/cognikit-labs/cognikit/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://www.npmjs.com/package/@cognikit/core"><img src="https://img.shields.io/npm/v/%40cognikit%2Fcore?color=blue" alt="npm version" /></a>
  <a href="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml"><img src="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
</p>

> **Early stage.** [`@cognikit/core`](./packages/core) is the only published package. React hooks (`useChat`) are next — see the [roadmap](./ROADMAP.md).

## What it is

Your frontend sends a conversation to **your backend**; your backend calls the model provider and streams the reply back. `@cognikit/core` handles the frontend half of that:

- sends the request and reads the streamed reply (Server-Sent Events)
- recognizes OpenAI, Anthropic, Gemini and CogniKit's own stream formats automatically
- turns everything into one set of typed chunks: text, tool calls, reasoning, usage, errors
- retries failed requests, supports cancelling, and assembles the final message for you

It has no UI dependencies and runs in browsers, Node.js, Deno and Cloudflare Workers.

## Install

```bash
npm install @cognikit/core
```

## Quick start

Get the finished reply:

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

Your backend can forward the provider's stream unchanged, or send CogniKit's own format — one JSON chunk per event:

```
data: {"type":"text-delta","textDelta":"Hello!"}

data: {"type":"finish","finishReason":"stop"}
```

See [Connecting your own backend](./packages/core/README.md#connecting-your-own-backend) for the exact request body.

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
   │  (tries each adapter)          stream/adapters/{openai,anthropic,gemini,cognikit}.ts
   ▼
 chunks ──► your code               runChat assembles the reply (stream/accumulate.ts)
                                    chatMachine keeps multi-turn UI state (state/chat-machine.ts)
```

[`types.ts`](./packages/core/src/types.ts) defines `Message` and `StreamChunk`, the vocabulary everything else uses. The rest is optional add-ons: middleware, retry policy, request dedup and `stream: false` decoding.

## Repository layout

```
packages/core/      @cognikit/core — the library (the only real code today)
packages/react/     @cognikit/react — placeholder; useChat goes here next
apps/playground/    demo app
apps/docs/          docs site
docs/               architecture notes and decision records (ADRs)
```

## Documentation

- [Core API reference](./packages/core/README.md) — every export, the backend contract, known limitations
- [Roadmap](./ROADMAP.md) — what's planned
- [Contributing](./CONTRIBUTING.md) — setup (`pnpm install && pnpm build && pnpm test`), commit style, changesets

## License

[MIT](./LICENSE)
