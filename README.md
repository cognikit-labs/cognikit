<p align="center">
  <h1 align="center">CogniKit</h1>
  <p align="center">
    <strong>Type-safe toolkit for AI-powered applications</strong>
  </p>
</p>

<p align="center">
  <a href="https://github.com/cognikit-labs/cognikit/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://www.npmjs.com/package/@cognikit/core"><img src="https://img.shields.io/npm/v/%40cognikit%2Fcore?color=blue" alt="npm version" /></a>
  <a href="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml"><img src="https://github.com/cognikit-labs/cognikit/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.8-blue?logo=typescript" alt="TypeScript" /></a>
</p>

---

> **CogniKit is in early stage development.** [`@cognikit/core`](./packages/core) is stable and published - the React, Agents, and DevTools packages are under active development. See the [roadmap](./ROADMAP.md) for details.

---

## What is CogniKit?

CogniKit is a modular, framework-agnostic toolkit for building AI-powered user interfaces. It provides a core runtime that works anywhere JavaScript runs - Node.js, Deno, Cloudflare Workers, browsers - paired with an upcoming set of headless React hooks and components for streaming chat, voice, tool calling, and generative artifacts.

**Today, `@cognikit/core` is the only published package.** It gives you everything you need to talk to LLM APIs from any JavaScript environment: types, streaming, retry, middleware, and state machines.

## Features

- **Multi-provider auto-detection** - OpenAI, Anthropic (extended thinking), Gemini, and CogniKit-native wire formats decoded automatically, including parallel tool calls and multiple completion choices
- **Streaming pipeline** - Full request lifecycle: fetch → SSE parse → decode → retry → middleware → dedup
- **SSE parser** - Incremental, handles partial chunks (split multi-byte UTF-8), CR/LF/CRLF, comments, abort signals
- **Automatic retry** - Exponential backoff with full jitter, `Retry-After` header support, configurable predicates
- **Middleware system** - Intercept and transform requests, chunks, and errors; built-in auth + debug middleware
- **Request deduplication** - In-flight request caching prevents duplicate API calls
- **State machines** - XState v5 machines for chat and stream lifecycles (idle → connecting → streaming → done/error/aborted)
- **Dual API** - Push-based `runChat()` (callbacks) or pull-based `streamChat()` (async iterable)
- **Non-streaming mode** - Set `stream: false` for plain JSON responses, decoded into the same typed shapes
- **Multi-modal content** - `Message.content` accepts text strings or `ContentPart[]` (text, image, file)
- **Strict TypeScript** - Discriminated unions, exhaustive switch, generics, strict null checks
- **Zero UI dependencies** - Runs anywhere JavaScript runs
- **250+ tests** - Contract tests against recorded provider SSE, fuzz-tested chunk boundary handling

## Installation

```bash
npm install @cognikit/core
```

The React, Agents, and DevTools packages are not yet published. Subscribe to [releases](https://github.com/cognikit-labs/cognikit/releases) or watch the [roadmap](./ROADMAP.md).

## Quick Start

### Streaming chat with callbacks

```ts
import { runChat, authMiddleware } from "@cognikit/core";

const { abort, done } = runChat({
  api: "https://api.openai.com/v1/chat/completions",
  model: "gpt-4o",
  messages: [{ id: "1", role: "user", content: "Tell me a joke" }],
  middleware: [authMiddleware(`Bearer ${process.env.OPENAI_API_KEY}`)],

  onChunk(chunk) {
    if (chunk.type === "text-delta") process.stdout.write(chunk.textDelta);
    if (chunk.type === "error") console.error(chunk.error);
  },

  onFinish(response) {
    console.log(`\nDone. Tokens: ${response.usage?.totalTokens}`);
  },

  onError(error) {
    console.error("Request failed:", error.message);
  },
});

abort(); // cancel mid-stream
await done; // wait for completion
```

### Pull-based streaming (async iterable)

```ts
import { streamChat } from "@cognikit/core";

for await (const chunk of streamChat({
  api: "/api/chat",
  messages: [{ id: "1", role: "user", content: "What is 2+2?" }],
})) {
  if (chunk.type === "text-delta") appendToUI(chunk.textDelta);
  if (chunk.type === "finish") console.log("Done:", chunk.finishReason);
}
```

### With retry, dedup, and middleware

```ts
import { runChat, authMiddleware, debugMiddleware, createDedupCache } from "@cognikit/core";

const dedup = createDedupCache();

runChat({
  api: "/api/chat",
  messages: [{ id: "1", role: "user", content: "Hi" }],
  middleware: [authMiddleware(token), debugMiddleware()],
  retry: { maxRetries: 3, initialDelay: 1000 },
  dedupCache: dedup,

  onChunk(chunk) {
    switch (chunk.type) {
      case "text-delta":       return appendText(chunk.textDelta);
      case "tool-call":        return renderToolCall(chunk.toolCall);
      case "tool-result":      return renderToolResult(chunk.toolResult);
      case "reasoning-delta":  return appendReasoning(chunk.textDelta);
      case "error":            return showError(chunk.error);
      case "finish":           return finalize(chunk.finishReason, chunk.usage);
    }
  },
});
```

### Connect your own backend

CogniKit sends one fixed JSON request shape to whatever `api` URL you configure - it never calls a provider directly. Your backend can relay a real provider's response untouched, or emit the 10-line CogniKit-native format:

```
data: {"type":"text-delta","textDelta":"Hel"}

data: {"type":"text-delta","textDelta":"lo!"}

data: {"type":"finish","finishReason":"stop","usage":{"totalTokens":12}}
```

Read the full [core docs](./packages/core/README.md#connecting-your-own-backend) for the complete request/response contract.

## Why CogniKit?

- **Provider-agnostic** - Never locked into a single AI vendor. Your backend routes to any model. CogniKit auto-detects the wire format.
- **Framework-agnostic core** - `@cognikit/core` works in Node.js, Deno, Cloudflare Workers, and browsers. No React, no DOM - just TypeScript.
- **Headless by design** - Logic and state are separated from presentation. Bring your own styling, or use our React components when they ship.
- **Type-safe everywhere** - Discriminated unions for stream chunks, generics for hooks, exhaustive switch. No `any`, no guesswork.
- **MIT licensed** - Free forever. No paid tiers, no commercial license.
- **Accessibility built-in** - WCAG 2.1 AA compliance from day one (in React components).

## Packages

| Package | Status | Description |
|---------|--------|-------------|
| [`@cognikit/core`](./packages/core) | **Stable** · v0.1.3 | Types, streaming pipeline, SSE parser, provider adapters, middleware, retry, dedup, state machines |
| `@cognikit/react` | **Building** · Phase 2 | Hooks (`useChat`, `useThread`, `useToolCall`, `useArtifact`, `useVoice`) and headless components |
| `@cognikit/agents` | **Planned** · Phase 3 | Tool registry & execution, Zod validation, planning, memory, workflows, tracing |
| `@cognikit/devtools` | **Planned** · Phase 4 | Inspector, streaming debugger, token usage/cost, state machine visualization |
| `create-cognikit` | **Planned** · Phase 5 | CLI scaffolding for new CogniKit projects |

Vue, Svelte, and Solid bindings are planned **post-1.0** - see [Roadmap](./ROADMAP.md#future-post-10).

## Architecture

CogniKit revolves around five flagship packages. `@cognikit/core` is the framework-agnostic foundation - the React, Agents, and DevTools packages all build on top of it.

```
 ┌───────────────────────────────────────────────────────┐
 │                   Your Application                    │
 └───────────┬─────────────────────────────┬─────────────┘
             │                             │
 ┌───────────▼───────────┐  ┌──────────────▼─────────────┐
 │  @cognikit/react.     │  │  @cognikit/agents          │
 │  Hooks + Components   │  │  Tool registry, planning,  │
 │  for React 19         │  │  memory, workflows         │
 └───────────┬───────────┘  └──────────────┬─────────────┘
             │                             │
 ┌───────────▼─────────────────────────────▼─────────────┐
 │              @cognikit/core      v0.1.3               │
 │     Types • Streaming (SSE) • Provider adapters •     │
 │     Middleware • Retry • State machines (XState)      │
 └───────────────────────────┬───────────────────────────┘
                             │ (dev-time)
               ┌─────────────▼────────────┐
               │  @cognikit/devtools      │
               │  Inspector, debugging,   │
               │    token usage, OTEL     │
               └──────────────────────────┘

       create-cognikit  📋 → scaffolds new projects
        on top of core / react / agents / devtools
```

## Documentation

- [Core API Reference](./packages/core/README.md) - Full `@cognikit/core` docs: types, streaming, middleware, retry, dedup, state machines, backend contract
- [Design Principles](./DESIGN_PRINCIPLES.md) - Why we build the way we do
- [API Guidelines](./API_GUIDELINES.md) - Conventions for contributors
- [Roadmap](./ROADMAP.md) - Where we're headed
- [FAQ](./FAQ.md) - Common questions & answers

## Community

- [GitHub Discussions](https://github.com/cognikit-labs/cognikit/discussions) - Ask questions and share ideas
- [Issues](https://github.com/cognikit-labs/cognikit/issues) - Bug reports and feature requests

## Contributing

We welcome contributions of all kinds. Check out the [Contributing Guide](./CONTRIBUTING.md) to get started, and see the [Roadmap](./ROADMAP.md) for current priorities.

- **Prerequisites**: Node 20+, pnpm 9+, Git 2.30+
- **Setup**: `git clone → pnpm install → pnpm build → pnpm test`
- **Commit style**: [Conventional Commits](https://www.conventionalcommits.org/)
- **Versioning**: [Changesets](https://github.com/changesets/changesets) with independent per-package versions

## License

CogniKit is open source software [licensed as MIT](./LICENSE).
