# Roadmap

CogniKit is **the frontend half of AI chat, for apps that bring their own backend**. Your backend — in any language — runs the model, agents, tools and keys; it streams replies to the frontend in the small [CogniKit protocol](./docs/protocol.md). CogniKit makes the frontend side easy and the backend side easy to get right.

This roadmap is deliberately short. Each phase ends with something people can use; later phases only start when earlier ones are in real use. The reasoning behind the scope is in [ADR 0008](./docs/adr/0008-bring-your-own-backend.md).

---

## Phase 1: Core and protocol ✅ Complete

**Deliverable:** `@cognikit/core` (published) and the protocol spec.

| # | Item | Status |
|---|------|--------|
| 1 | Monorepo tooling: pnpm, Turborepo, TypeScript, Biome, Vitest, Changesets, CI | ✅ |
| 2 | Types: `Message`, `ToolCall`, `ToolResult`, `StreamChunk`, `ChatOptions` | ✅ |
| 3 | SSE parser: split packets, UTF-8, CRLF, comments, abort closes the connection | ✅ |
| 4 | `streamChat()` / `runChat()`: request, decode, assemble reply (text, tool calls, reasoning, usage) | ✅ |
| 5 | Retry with backoff and `Retry-After`, never after output has arrived; silence timeout; stop works at any point; custom `fetch` and `credentials` | ✅ |
| 6 | Middleware and request dedup | ✅ |
| 7 | `chatMachine`: multi-turn chat state for UI bindings | ✅ |
| 8 | [Protocol spec](./docs/protocol.md) with Next.js/Hono/Bun, Express and FastAPI backends | ✅ |
| 9 | Protocol validation: off-spec chunks become clear `INVALID_CHUNK` errors | ✅ |
| 10 | Tests: protocol, fuzzing of packet splits, end-to-end; 95% coverage | ✅ |

---

## Phase 2: React — make it usable 🔄 In progress

**Goal:** a React app talks to its backend with one hook.

**Deliverable:** `useChat` in `@cognikit/core/react` (same package, React as an optional peer dependency)

| # | Item | Status |
|---|------|--------|
| 1 | `useChat`: `messages`, `send`, `stop`, `status`, `error`, `retry`, built on `chatMachine` | ✅ |
| 2 | Tool-call round trip: run browser-side tools (`onToolCall`), ask the user to approve others (`addToolResult`), send results and continue | ✅ |
| 3 | Optimistic user messages; regenerate the last reply (`retry`); edit history (`setMessages`) | ✅ |
| 4 | Playground: a real chat page on `useChat` plus a small reference backend that speaks the protocol | ✅ |
| 5 | End-to-end tests against the reference backend over real HTTP (core and `useChat`'s logic) | ✅ |
| 6 | DOM tests of `useChat` re-rendering (jsdom + Testing Library) | 📋 |
| 7 | Publish `@cognikit/core` with `@cognikit/core/react` | 📋 |
| 8 | WebSocket transport: the same protocol over `ws(s)://` for backends that already use sockets, plus `encode`/`decode` to adapt existing socket APIs | ✅ |

---

## Phase 2b: Voice agents 🔄 In progress

**Goal:** a page talks to the app's own voice agent backend with one hook. Why now: [ADR 0009](./docs/adr/0009-voice-agents.md).

**Deliverable:** `useVoice` in `@cognikit/core/react`, the session and transports in `@cognikit/core/voice`, and the [voice protocol](./docs/voice-protocol.md).

| # | Item | Status |
|---|------|--------|
| 1 | Voice protocol: events, WebSocket (PCM16) and WebRTC (offer/answer + data channel), Pipecat mapping | ✅ |
| 2 | `createVoiceSession` / `useVoice`: microphone, push-to-talk, transcript, tool calls, `end`, reconnects | ✅ |
| 3 | WebSocket and WebRTC transports; Web Audio capture (16 kHz) and playback with barge-in | ✅ |
| 4 | Scripted voice agent in the reference backend, end-to-end tests, playground Voice tab | ✅ |
| 5 | Test WebRTC against a real backend (first user's agent) | 📋 |
| 6 | Opus over WebSocket, if PCM bandwidth becomes a problem | 📋 |

---

## Phase 3: Backend kit — the differentiator 📋

**Goal:** building a correct backend in any language takes minutes, and you can prove it's correct.

| # | Item | Status |
|---|------|--------|
| 1 | Conformance checker: `npx cognikit check <url>` sends test requests and reports every protocol violation | 📋 |
| 2 | Small JavaScript helper for writing protocol streams (Web `Response` and Node) | 📋 |
| 3 | Small Python helper (FastAPI/Starlette), published to PyPI | 📋 |
| 4 | Ready-to-copy backends: Next.js, FastAPI, Express — each verified by the conformance checker in CI | 📋 |
| 5 | Protocol versioning rules (how chunk types are added without breaking clients) | 📋 |

---

## Phase 4: Richer chat UI 📋

**Goal:** the common chat UI pieces work well with streaming.

| # | Item | Status |
|---|------|--------|
| 1 | Markdown that renders cleanly while it streams (incomplete code blocks, lists) | 📋 |
| 2 | Headless tool-call and reasoning display primitives | 📋 |
| 3 | File and image attachments in messages | 📋 |
| 4 | Persistence hooks: load and save conversations through your backend | 📋 |
| 5 | Scroll management and accessibility (live regions, focus) | 📋 |

---

## Later — only if users ask for it

- Artifacts (code, charts, documents rendered beside the chat)
- A stream inspector for debugging what a backend sends
- Vue and Svelte bindings on top of the same core
- A starter CLI

## Not planned

These belong in the backend, which CogniKit deliberately leaves to you:

- Calling model providers or decoding their formats (OpenAI, Anthropic, Gemini, …)
- Agent loops, planning, memory and workflows
- API key handling in the frontend
- Model routing, response caching, RAG and prompt management
- Production observability for model calls

---

**Status:** ✅ Complete · 🔄 In progress · 📋 Planned

**Last updated:** 2026-12-08
