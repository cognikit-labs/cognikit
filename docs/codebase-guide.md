# Codebase Guide

A walkthrough of the CogniKit repository for maintainers: what every file is, where the flow starts, what to read in which order, and where to make common changes. Reading everything marked "read" takes about an hour.

## The model in one paragraph

An app's frontend sends the conversation to the app's **own backend** as a JSON `POST`. The backend — any language — runs whatever model or agent it wants and streams the reply back as server-sent events, one JSON chunk per event. That request/response format is the [CogniKit protocol](./protocol.md). `@cognikit/core` is the frontend half: it builds the request, reads and validates the stream, and assembles the reply. CogniKit never talks to model providers (see [ADR 0008](./adr/0008-bring-your-own-backend.md)).

```
your UI ──► @cognikit/core ──POST JSON──► your backend ──► model / agent / tools
            (typed chunks)  ◄──SSE chunks──
```

## Repo map

| Path | What it is | Read it? |
|---|---|---|
| `README.md` | What CogniKit is, quick start | **Read** |
| `docs/protocol.md` | The contract with backends | **Read** |
| `docs/voice-protocol.md` | The contract with voice agent backends | **Read** before touching `src/voice/` |
| `packages/core/src/` | The library — all the real code | **Read** (order below) |
| `AGENTS.md` | Short version of this guide, plus conventions, for AI coding agents | **Read** |
| `ROADMAP.md` | What's next and what's out of scope | **Read** |
| `packages/core/README.md` | API reference for every export | Skim |
| `docs/adr/0008-bring-your-own-backend.md` | Why the project is scoped this way | Skim |
| `docs/adr/0009-voice-agents.md` | Why voice is in, and why its own protocol | Skim |
| `docs/architecture/overview.md` | Why the repo is structured this way (packages, build, tests) | Skim |
| `CONTRIBUTING.md`, `API_GUIDELINES.md`, `DESIGN_PRINCIPLES.md` | How to contribute; naming and API rules; principles | When contributing |
| `packages/core/src/__tests__/` | Tests (map below) | When changing code |
| `apps/reference-backend/` | Protocol backend with scripted scenarios and a scripted voice agent (`src/voice.ts`); hosts the end-to-end tests | Skim `src/server.ts` |
| `apps/playground/` | Chat and Voice tabs on `useChat`/`useVoice` against the reference backend (`pnpm playground:dev`) | Try it |
| `.changeset/` | Pending release notes, one file per change | When releasing |
| `docs/adr/0001`–`0007` | Earlier decisions (0003 is superseded) | When needed |
| `package.json`, `pnpm-workspace.yaml`, `turbo.json` | Workspace, scripts, task pipeline | When needed |
| `tsconfig.base.json`, `biome.json`, `vitest.workspace.ts` | TypeScript, lint/format, test config | When needed |
| `.husky/`, `.lintstagedrc.js`, `commitlint.config.js` | Git hooks | When needed |
| `.github/workflows/ci.yml` | CI | When needed |
| `CHANGELOG.md`, `FAQ.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `LICENSE` | Project housekeeping | When needed |

## Where the flow starts

A library has no `main()`. There are two entry points, depending on the question:

- **"What can users import?"** → `packages/core/src/index.ts` (the main entry, framework-free), `packages/core/src/voice/index.ts` (`@cognikit/core/voice`, framework-free) and `packages/core/src/react/index.ts` (`@cognikit/core/react`). `packages/core/package.json` `exports` maps them to `dist/index.js`, `dist/voice/index.js` and `dist/react/index.js`, which `tsc -b` builds. If it isn't exported there, it isn't public. Only `src/react/` may import React.
- **"What happens when a request runs?"** → `streamChat()` in `packages/core/src/stream/pipeline.ts`. Every request starts there; `runChat()` is a wrapper around it.

## Reading order

Paths from step 2 on are under `packages/core/src/`.

| # | File | What to look for | Time |
|---|---|---|---|
| 1 | [`docs/protocol.md`](./protocol.md) | Request body, chunk types and their required fields, error and retry rules | 15 min |
| 2 | `types.ts` | `Message`, the `StreamChunk` union, `ChatOptions` — the vocabulary everything uses | 10 min |
| 3 | `index.ts` | The public API, grouped by area | 2 min |
| 4 | `stream/pipeline.ts` | The hub: request building, fetch, retry loop, `runChat` | 15 min |
| 5 | `stream/sse-parser.ts` | Bytes → SSE events: split packets, UTF-8, abort and cleanup | 10 min |
| 6 | `stream/transport.ts`, `stream/chunk-decoder.ts`, `stream/protocol.ts` | The HTTP transport; SSE events → validated `StreamChunk`s; what happens to off-spec data | 10 min |
| 7 | `stream/accumulate.ts` | How chunks become a reply: tool-call arguments, reasoning blocks, usage | 5 min |
| 8 | `state/chat-machine.ts` | Multi-turn state for UI bindings | 5 min |
| 9 | `react/chat-store.ts`, `react/use-chat.ts` | `useChat`: all logic in the React-free store; the hook only subscribes React to it | 10 min |
| 10 | `stream/websocket.ts` | The WebSocket transport: shared socket, `requestId` routing, cancel, close handling | As needed |
| 11 | `stream/retry.ts`, `middleware.ts`, `dedup.ts`, `content.ts`, `id.ts` | Add-ons: retry policy, hooks, request sharing, helpers | As needed |
| 12 | [`docs/voice-protocol.md`](./voice-protocol.md), then `voice/session.ts`, `voice/websocket.ts`, `voice/webrtc.ts`, `voice/audio.ts` | Voice: the call lifecycle (start/ready/end, reconnects, tool calls), the two transports, Web Audio capture and playback | When working on voice |

## One request, traced

`streamChat(options)` — `stream/pipeline.ts`

1. If `options.dedupCache` is set, `dedupCache.deduplicate(...)` (`dedup.ts`) lets identical concurrent requests share one stream.
2. `streamCore` runs the **retry loop**. For each attempt it runs `executeRequest`, passes every chunk through `applyChunkMiddleware` (`middleware.ts`) and yields it. On failure: if the caller aborted, emit `ABORTED`; otherwise retry with `calculateBackoff` (`stream/retry.ts`) — waiting with an abortable `sleep` — **only if no output was yielded yet**, else emit `STREAM_INTERRUPTED`. If the stream ends without a `finish` (and without an error), it adds one.
3. `executeRequest` runs one attempt, with its own `AbortController` combining the caller's signal and the silence `timeout` (reset whenever the transport reports activity, paused while the consumer handles a chunk):
   - `buildRequestBody` + `serializeMessage` → the protocol's camelCase JSON body; `buildHeaders` → `Content-Type`/`Accept`
   - `applyRequestMiddleware` → e.g. `authMiddleware` adds `Authorization`
   - `resolveTransport` → `options.transport`, else `webSocketTransport` for `ws(s)://` URLs, else `httpTransport` — then yields what `transport.send()` yields
4. **HTTP** (`stream/transport.ts`): `options.fetch ?? fetch`, then `validateResponse` → non-2xx becomes an error (4xx not retryable; 429/5xx retryable, with `Retry-After`). `stream: false` → `decodeResponse` (`stream/protocol.ts`); otherwise `readStreamChunks` (`stream/chunk-decoder.ts`) → `parseSSEStream` (`stream/sse-parser.ts`) yields `SSEEvent`s → `decodeChunk` → `decodeChunkPayload` (`stream/protocol.ts`) validates each one into `StreamChunk`s.
5. **WebSocket** (`stream/websocket.ts`): one `Connection` per URL, shared by requests. `send` registers the request under a `requestId`, sends the request frame (queued until the socket opens), and yields chunks as frames arrive — each parsed and validated with `decodeChunkPayload`, routed by `requestId`. A `finish` (without `index`), `error` or `done` frame ends the request; stop sends `cancel`; a close fails every open request (retryable unless the close code says otherwise).

`runChat(options)` iterates `streamChat` and folds the chunks into a `ChatResponse` using `accumulateToolCall`, `accumulateReasoning`, `usageFromChunk` and `finalizeToolCalls` (`stream/accumulate.ts`). `chatMachine` (`state/chat-machine.ts`) uses the same helpers when it receives `CHUNK` events.

`useChat(options)` (`react/use-chat.ts`) creates a store with `createChatStore` (`react/chat-store.ts`) and subscribes to it. The store's `send` → `request` sends `SEND` to a `chatMachine` actor, feeds it every chunk from `streamChat`, then `DONE`; if the reply ends with tool calls, `runTools` calls `onToolCall` and `continueWithResults` sends the results as a `tool` message.

## Tests map

Unit tests live in `packages/core/src/__tests__/`, one file per module. End-to-end tests live in `apps/reference-backend/src/__tests__/e2e.test.ts`: they start the reference backend and run the public API against it over real HTTP.

| Test file | Covers |
|---|---|
| `apps/reference-backend/…/e2e.test.ts` | Every backend scenario over HTTP: streaming, tool round trip, retries, errors, stop, timeouts, keep-alives, `chatMachine` multi-turn |
| `protocol.test.ts` | Every chunk type; every way a backend can send bad data |
| `fuzz/sse-chunk-boundary.fuzz.test.ts` | Parser + decoder with packets split at random bytes (`fast-check`) |
| `sse-parser.test.ts` | SSE parsing, abort, listener and connection cleanup |
| `chunk-decoder.test.ts` | `readStreamChunks` over realistic and broken streams |
| `pipeline.test.ts` | Request body, headers, retries, abort, timeouts, custom `fetch`, non-streaming, reply assembly |
| `websocket.test.ts` | WebSocket transport against a fake socket: routing, concurrency, cancel, close codes, retries, timeout, `encode`/`decode` |
| `apps/reference-backend/…/websocket.e2e.test.ts` | The same scenarios over a real WebSocket (Node 22+), including `useChat`'s logic |
| `accumulate.test.ts` | Tool-call, reasoning and usage folding |
| `state-machine.test.ts` | `chatMachine`, including multi-turn and tool calls |
| `react/chat-store.test.ts` | `useChat`'s logic: streaming, stop, errors, retry, tool round trips, `maxSteps`, history |
| `react/use-chat.test.ts`, `react/main-entry.test.ts` | The hook renders (incl. server-side); the main entry never reaches React |
| `apps/reference-backend/…/use-chat.e2e.test.ts` | `useChat`'s logic against the real server |
| `retry.test.ts`, `middleware.test.ts`, `dedup.test.ts` | The add-ons |
| `content.test.ts`, `types.test.ts`, `index.test.ts` | Helpers, type shapes, exports |
| `voice/session.test.ts` | Voice session with a fake transport: start/ready, transcript, tool calls, push-to-talk, `end`, reconnect schedule, timeouts |
| `voice/transports.test.ts` | WebSocket voice transport (fake socket, audio routing, mic gating, `encode`/`decode`) and WebRTC (fake peer connection and `fetch`) |
| `voice/protocol-audio.test.ts` | Voice event validation; PCM16 conversion and resampling |
| `react/use-voice.test.ts` | `useVoice` renders (incl. server-side) |
| `apps/reference-backend/…/voice.e2e.test.ts` | Voice calls against the scripted agent over a real WebSocket: tool round trip, `end`, reconnects, refusals, mic streaming, push-to-talk, barge-in |

```bash
pnpm --filter @cognikit/core test                     # all core tests
pnpm --filter @cognikit/core test:watch               # watch mode
cd packages/core && npx vitest run protocol           # files matching "protocol"
cd packages/core && npx vitest run --coverage         # coverage report
pnpm --filter reference-backend test                  # end-to-end tests
pnpm playground:dev                                   # try it by hand at http://localhost:3002
```

## What runs automatically

| When | What | Config |
|---|---|---|
| `git commit` | Biome formats and lints staged files | `.husky/pre-commit`, `.lintstagedrc.js` |
| `git commit` | Commit message must follow Conventional Commits | `.husky/commit-msg`, `commitlint.config.js` |
| `git push` | `pnpm test` | `.husky/pre-push` |
| Pull requests, pushes to `main` | Lint, then typecheck, test, build, changeset check and core's size limit (18 KB) in parallel | `.github/workflows/ci.yml` |
| Release | Manual: `pnpm version` consumes `.changeset/*.md`, then publish | [ADR 0004](./adr/0004-release-strategy.md) |

## Where to change what

**Add a chunk type**
1. `types.ts` — add the interface and include it in `StreamChunk`.
2. `stream/protocol.ts` — decode and validate it in `decodeChunkPayload`.
3. `stream/accumulate.ts` (and `state/chat-machine.ts`) — only if it changes the assembled reply.
4. `docs/protocol.md` — document it; older clients skip unknown types, so adding one is backward compatible.
5. Tests in `protocol.test.ts`, plus a changeset.

**Change the request body** — `buildRequestBody`/`serializeMessage` in `stream/pipeline.ts`, then `docs/protocol.md`. Backends depend on this shape: it's a breaking change unless you only add optional fields.

**Change retry behavior** — policy in `stream/retry.ts` (`isRetryableError`, `calculateBackoff`); the loop and the "no retry after output" rule in `streamCore` (`stream/pipeline.ts`).

**Add a transport** — implement `Transport` (`stream/transport.ts`): `send(request)` yields chunks and calls `request.onActivity()` whenever data arrives; throw to fail the attempt (`retryable: false` for errors a retry can't fix). Retry, timeout, stop and middleware come from the pipeline. `stream/websocket.ts` is the worked example.

**Change validation rules** — `stream/protocol.ts`; keep `docs/protocol.md` ("Chunk types" and "Rules") in sync.

**Add a voice event** — `voice/types.ts` (the union), `voice/protocol.ts` (validate it), `voice/session.ts` (`handleEvent`), `docs/voice-protocol.md`. Unknown types are skipped by older clients, so adding one is backward compatible. Test in `voice/protocol-audio.test.ts` and `voice/session.test.ts`.

**Change the public API** — export from `index.ts` (and `stream/index.ts` for stream modules), document in `packages/core/README.md`, add a changeset.
