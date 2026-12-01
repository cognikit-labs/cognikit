# AGENTS.md — CogniKit Development Guide

Entry point for AI coding agents working on CogniKit. **Keep it current after every meaningful change.**

## What this is

CogniKit is a toolkit for AI chat frontends. The frontend sends a conversation to the app's own backend; the backend calls a model provider and streams the reply back. `@cognikit/core` is the frontend half: it sends the request, reads the streamed reply, and turns any supported provider format into one typed `StreamChunk` union.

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

1. **`stream/pipeline.ts`** — `streamChat()` builds the JSON body, applies request middleware, fetches, checks the HTTP status and retries transient failures (only before any output has been yielded). `runChat()` wraps it and resolves with the assembled reply.
2. **`stream/sse-parser.ts`** — bytes → SSE events.
3. **`stream/chunk-decoder.ts`** — SSE events → `StreamChunk`s, via the adapters in **`stream/adapters/`** (OpenAI, Anthropic, Gemini, CogniKit; the first that recognizes an event wins), plus per-stream fix-ups such as tool-call id resolution.
4. **`stream/accumulate.ts`** — folds chunks into tool calls, reasoning blocks and usage. Shared by `runChat()` and `chatMachine`.
5. **`state/chat-machine.ts`** — XState machine holding multi-turn chat state for UI bindings.

`types.ts` defines `Message` and `StreamChunk`. Optional add-ons: `middleware.ts`, `stream/retry.ts`, `dedup.ts`, and `stream/adapters/responses/` (for `stream: false`).

### Two ways to consume a stream — keep both

- `runChat()` — promise API for non-UI code; returns a `ChatResponse`.
- `chatMachine` — state store for `@cognikit/react`'s `useChat`. Build `useChat` by sending `SEND`, then `CHUNK` for each chunk from `streamChat()`, then `DONE`/`ERROR`/`ABORT`. Don't wrap `runChat()`.

## Known gaps

- Dedup: if the first caller stops reading, joined callers' streams end too; the key ignores `tools` and `maxTokens`.
- `Provider.fetch` is declared but not used; the pipeline always calls the global `fetch`.
- Zod schemas as tool `parameters` are not converted — pass JSON Schema.
- The Vercel AI SDK stream format is not recognized (decodes to empty text).
- SSE lines ending in a bare CR (no LF) are not split.
- Provider fixtures in `src/__tests__/fixtures/recorded/` are hand-written; re-record with `pnpm --filter @cognikit/core fixtures:record`.
- Test coverage is 82% (goal 90%).

## What to work on next

1. `useChat` in `@cognikit/react`, plus a playground page that talks to a real backend (text, tool call, second turn, stop).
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
