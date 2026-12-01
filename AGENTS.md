# AGENTS.md — CogniKit Development Guide

Entry point for AI coding agents working on CogniKit. **Keep it current after every meaningful change.**

## What this is

CogniKit is the frontend half of AI chat **for apps that bring their own backend**. The frontend sends the conversation to the app's backend (any language); the backend runs whatever model or agent it wants and streams the reply back in the [CogniKit protocol](./docs/protocol.md). `@cognikit/core` sends the request, decodes and validates the stream into typed `StreamChunk`s, and assembles the reply.

**Direction:** CogniKit does not decode provider formats (OpenAI, Anthropic, Gemini, …) and never calls providers. Supporting them means chasing each vendor's changes; the backend owns that. Keep the protocol small, documented and stable — `docs/protocol.md` is the contract, and changing it is a breaking change.

- pnpm workspaces + Turborepo, strict TypeScript 5.8 (`moduleResolution: "bundler"`)
- Biome for lint and format, Vitest for tests, Changesets for versioning
- CI: lint, then typecheck/test/build/changeset-check/size in parallel. Release is manual — see [ADR 0004](./docs/adr/0004-release-strategy.md)

## Current state

| Package | State |
|---|---|
| `packages/core` — `@cognikit/core` | Published (0.1.x). The only real code. |
| `packages/react` — `@cognikit/react` | Empty placeholder. `useChat` is the next thing to build. |
| `apps/playground`, `apps/docs` | Small Vite apps; no real chat demo yet. |

`agents`, `devtools` and `create-cognikit` are planned ([ROADMAP.md](./ROADMAP.md)) but have no package yet. Create a package only when real code goes into it.

## How core works

One request, top to bottom (all paths under `packages/core/src`):

1. **`stream/pipeline.ts`** — `streamChat()` builds the JSON request body (camelCase, per the protocol), applies request middleware, fetches, checks the HTTP status and retries transient failures (only before any output has been yielded). `runChat()` wraps it and resolves with the assembled reply.
2. **`stream/sse-parser.ts`** — bytes → SSE events.
3. **`stream/chunk-decoder.ts`** + **`stream/protocol.ts`** — SSE events → `StreamChunk`s. `protocol.ts` validates each chunk against the spec: off-spec data becomes an `error` chunk (`PARSE_ERROR`/`INVALID_CHUNK`), unknown types are skipped.
4. **`stream/accumulate.ts`** — folds chunks into tool calls, reasoning blocks and usage. Shared by `runChat()` and `chatMachine`.
5. **`state/chat-machine.ts`** — XState machine holding multi-turn chat state for UI bindings.

`types.ts` defines `Message` and `StreamChunk`. Optional add-ons: `middleware.ts`, `stream/retry.ts`, `dedup.ts`, and `decodeResponse` in `protocol.ts` (for `stream: false`).

### Two ways to consume a stream — keep both

- `runChat()` — promise API for non-UI code; returns a `ChatResponse`.
- `chatMachine` — state store for `@cognikit/react`'s `useChat`. Build `useChat` by sending `SEND`, then `CHUNK` for each chunk from `streamChat()`, then `DONE`/`ERROR`/`ABORT`. Don't wrap `runChat()`.

## Known gaps

- Dedup: if the first caller stops reading, joined callers' streams end too; the key ignores `tools` and `maxTokens`.
- No way to pass a custom `fetch` (the pipeline always uses the global one).
- Zod schemas as tool `parameters` are not converted — pass JSON Schema.
- SSE lines ending in a bare CR (no LF) are not split.

## What to work on next

1. `useChat` in `@cognikit/react`, plus a playground with a small reference backend speaking the protocol (text, tool call, second turn, stop).
2. Let that work drive changes to core; close the known gaps it runs into.

## Conventions

- **Imports use `.js` extensions** (required by `moduleResolution: "bundler"`): `import { streamChat } from './stream/pipeline.js';`
- **Named exports only**, re-exported through each package's `index.ts`. Use `export type { … }` for types.
- `@cognikit/core` has one runtime dependency (`xstate`). Framework packages take `react` as a `peerDependency`; internal deps use `workspace:*`.
- **Comments say what and why**, briefly. No change history or "previously…" notes — that belongs in commits and changesets.
- **Commits**: [Conventional Commits](https://www.conventionalcommits.org/), e.g. `fix(core): …`, `feat(react): …`.
- **Changesets**: every user-visible change to a published package needs one (`pnpm changeset`), with a `### Breaking Changes` section when applicable.
- **Tests**: Vitest, in `src/__tests__/*.test.ts`. Add a regression test that fails without the fix.

## Commands

```bash
pnpm install
pnpm build                               # all packages
pnpm test                                # all tests
pnpm typecheck
pnpm check                               # Biome lint + format check
pnpm --filter @cognikit/core test        # one package
pnpm --filter @cognikit/core test:watch
pnpm playground:dev                      # demo app
pnpm docs:dev                            # docs site
pnpm changeset                           # record a change for release
```

**Last updated**: 2026-12-01
