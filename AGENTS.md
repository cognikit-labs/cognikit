# AGENTS.md — CogniKit Development Guide

Entry point for AI coding agents working on CogniKit. **Keep it current after every meaningful change.**

## What this is

CogniKit is the frontend half of AI chat **for apps that bring their own backend**. The frontend sends the conversation to the app's backend (any language); the backend runs whatever model or agent it wants and streams the reply back in the [CogniKit protocol](./docs/protocol.md). `@cognikit/core` sends the request, decodes and validates the stream into typed `StreamChunk`s, and assembles the reply.

**Direction:** CogniKit does not decode provider formats (OpenAI, Anthropic, Gemini, …) and never calls providers. Supporting them means chasing each vendor's changes; the backend owns that. Keep the protocol small, documented and stable — `docs/protocol.md` is the contract, and changing it is a breaking change.

**Voice agents** follow the same rule with their own spec, [`docs/voice-protocol.md`](./docs/voice-protocol.md): JSON events plus audio over WebSocket or WebRTC. CogniKit does not speak voice frameworks' client protocols (Pipecat RTVI, LiveKit, …); backends map to CogniKit events. See [ADR 0009](./docs/adr/0009-voice-agents.md).

- pnpm workspaces + Turborepo, strict TypeScript 5.8 (`moduleResolution: "bundler"`)
- Biome for lint and format, Vitest for tests, Changesets for versioning
- CI: lint, then typecheck/test/build/changeset-check/size in parallel. Release is manual — see [ADR 0004](./docs/adr/0004-release-strategy.md)

## Current state

| Package | State |
|---|---|
| `packages/core` — `@cognikit/core` | Published (0.1.x). The only package. Main entry is framework-free; `@cognikit/core/voice` (`src/voice/`) is the framework-free voice client; `@cognikit/core/react` (`src/react/`) adds `useChat` and `useVoice`. |
| `apps/reference-backend` | Dependency-free Node server speaking the protocol over HTTP/SSE and WebSocket, with scripted scenarios (tools, errors, stalls, …), plus a scripted voice agent at `/api/voice` (`src/voice.ts`). Hosts the end-to-end tests (the WebSocket ones need Node 22+). Never published. |
| `apps/playground` | Vite page against the reference backend: a Chat tab on `useChat` (HTTP/WebSocket toggle) and a Voice tab on `useVoice`. |

Framework bindings are **subpaths of `@cognikit/core`**, not separate packages (ADR 0008 amendment). Agents, models and keys belong to the app's backend, so there is no `@cognikit/agents`. See [ROADMAP.md](./ROADMAP.md) for what's planned and [ADR 0008](./docs/adr/0008-bring-your-own-backend.md) for why. Create a package only when real code goes into it.

## How core works

One request, top to bottom (all paths under `packages/core/src`). The full walkthrough — every file, reading order, call chain, tests map, change recipes — is in [docs/codebase-guide.md](./docs/codebase-guide.md).

1. **`stream/pipeline.ts`** — `streamChat()` builds the JSON request body (camelCase, per the protocol), applies request middleware, hands the request to a transport and retries transient failures (only before any output has been yielded). `runChat()` wraps it and resolves with the assembled reply.
2. **`stream/transport.ts`** — the `Transport` interface and `httpTransport` (default: fetch, status check, SSE or JSON). **`stream/websocket.ts`** — `webSocketTransport`, picked automatically for `ws(s)://` URLs: one shared socket per URL, replies routed by `requestId`, `cancel` on stop.
3. **`stream/sse-parser.ts`** — bytes → SSE events.
4. **`stream/chunk-decoder.ts`** + **`stream/protocol.ts`** — SSE events → `StreamChunk`s. `protocol.ts` validates each chunk against the spec: off-spec data becomes an `error` chunk (`PARSE_ERROR`/`INVALID_CHUNK`), unknown types are skipped.
5. **`stream/accumulate.ts`** — folds chunks into tool calls, reasoning blocks and usage. Shared by `runChat()` and `chatMachine`.
6. **`state/chat-machine.ts`** — XState machine holding multi-turn chat state for UI bindings.

`types.ts` defines `Message` and `StreamChunk`. Optional add-ons: `middleware.ts`, `stream/retry.ts`, `dedup.ts`, and `decodeResponse` in `protocol.ts` (for `stream: false`).

### Two ways to consume a stream — keep both

- `runChat()` — promise API for non-UI code; returns a `ChatResponse`.
- `chatMachine` — state store for UI bindings, driven by `SEND`, `CHUNK` (each chunk from `streamChat()`), then `DONE`/`ERROR`/`ABORT`.

### React (`src/react/`, published as `@cognikit/core/react`)

- **`react/chat-store.ts`** — all of `useChat`'s logic, with no React import: a `chatMachine` actor driven by `streamChat()`, the draft reply, stop/retry, tool round trips (`onToolCall`, `addToolResult`, `maxSteps`), and a cached snapshot. Test behavior here, in Node.
- **`react/use-chat.ts`** — a thin wrapper: creates the store once, subscribes with `useSyncExternalStore`, aborts on unmount.
- **`react/use-voice.ts`** — `useVoice`, a thin wrapper over `createVoiceSession` (below).
- **Rule:** only files under `src/react/` may import `react`. Enforced by a Biome override (`biome.json`, run by core's `lint` script from the repo root) and by `__tests__/react/main-entry.test.ts`. React is an optional peer dependency (18 or 19).

### Voice (`src/voice/`, published as `@cognikit/core/voice`)

- **`voice/session.ts`** — `createVoiceSession()`: all of `useVoice`'s logic. Microphone permission, `url()` before every connection, `start` → `ready`, transcript turns, `onToolCall` → `tool-result` (once per id, per connection), push-to-talk muting, `end` vs drop, reconnect schedule. Test behavior here with a fake transport.
- **`voice/transport.ts`** — the `VoiceTransport` interface. **`voice/websocket.ts`** (JSON text frames + PCM16 binary frames, `encode`/`decode` hooks) and **`voice/webrtc.ts`** (offer POST, data channel `cognikit`, media tracks). Picked by URL: `ws(s)://` vs `http(s)://`.
- **`voice/audio.ts`** — `VoiceAudio`: Web Audio capture via an inline `AudioWorklet`, resampled to 16 kHz PCM16 in 20 ms frames; queued playback, `flush` on `interrupt`; `close` lets queued audio finish (the agent's goodbye).
- **`voice/protocol.ts`** — validates agent events (`INVALID_EVENT`, `PARSE_ERROR`; unknown types skipped).

## Known gaps

- Dedup: if the first caller stops reading, joined callers' streams end too; the key ignores `tools` and `maxTokens`.
- Zod schemas as tool `parameters` are not converted — pass JSON Schema.
- SSE lines ending in a bare CR (no LF) are not split.
- WebSocket: no auth headers (browser limitation; use the `url` option or cookies); a dropped socket is not resumed mid-reply.
- Voice: WebRTC has no reference backend (unit tests use a fake peer connection); WebSocket audio is PCM16 only (no Opus); real microphone capture is only checked by hand (the browser pane blocks microphones; the capture worklet was checked with a synthetic stream).

## What to work on next

1. Test voice WebRTC against a real backend (the survey team's agent), and gather feedback from the first `useVoice` integration.
2. Add DOM-based tests for `useChat` re-rendering (jsdom + Testing Library) — blocked on network access when the hook was built; the logic is covered by store tests.
3. Phase 3 of the roadmap: the backend kit (conformance checker, helpers).
4. Close known gaps as real use runs into them.

## Conventions

- **Imports use `.js` extensions** (required by `moduleResolution: "bundler"`): `import { streamChat } from './stream/pipeline.js';`
- **Named exports only**, re-exported through each package's `index.ts`. Use `export type { … }` for types.
- `@cognikit/core` has one runtime dependency (`xstate`). Framework packages take `react` as a `peerDependency`; internal deps use `workspace:*`.
- **Comments say what and why**, briefly. No change history or "previously…" notes — that belongs in commits and changesets.
- **Commits**: [Conventional Commits](https://www.conventionalcommits.org/), e.g. `fix(core): …`, `feat(react): …`.
- **Changesets**: every user-visible change to a published package needs one (`pnpm changeset`), with a `### Breaking Changes` section when applicable.
- **Tests**: Vitest, in `src/__tests__/*.test.ts`. Add a regression test that fails without the fix. Behavior visible over HTTP (streaming, retries, timeouts, stop) also gets a case in `apps/reference-backend/src/__tests__/e2e.test.ts`, with a scenario in `server.ts` if needed. Voice behavior gets a case in `voice.e2e.test.ts`, with a scenario or command in `voice.ts`.

## Commands

```bash
pnpm install
pnpm build                               # all packages
pnpm test                                # all tests
pnpm typecheck
pnpm check                               # Biome lint + format check
pnpm --filter @cognikit/core test        # one package
pnpm --filter @cognikit/core test:watch
pnpm playground:dev                      # playground + reference backend (http://localhost:3002)
pnpm --filter reference-backend test     # end-to-end tests over real HTTP
pnpm changeset                           # record a change for release
```

**Last updated**: 2026-12-08
