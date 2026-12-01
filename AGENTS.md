# AGENTS.md — CogniKit Development Guide

> This file is the entry point for AI coding agents (Claude, Gemini, Copilot, etc.)
> working on CogniKit. It describes the project, current state, conventions, and
> what to work on next. **Keep it updated after every meaningful change.**

---

## Project Overview

**CogniKit** is a modular, open-source toolkit for building AI-powered user interfaces.
It provides framework-agnostic core utilities (streaming, types, state machines) and
a rich set of React hooks and components (chat, voice, tool calling, artifacts).

- **Monorepo tool**: pnpm workspaces + Turborepo
- **Language**: Strict TypeScript 5.8, `moduleResolution: "bundler"`
- **Lint/Format**: Biome (flat config)
- **Test**: Vitest
- **Versioning**: Changesets with independent package versioning
- **CI**: GitHub Actions (lint, then typecheck/test/build/changeset-check/size in parallel; release is manual — see [ADR 0004](./docs/adr/0004-release-strategy.md))

---

## Current Phase: 1 — Core Runtime ✅ (complete)

**Goal**: Build the framework-agnostic `@cognikit/core` package.

### Completed in Phase 1

| Item | Details |
|------|---------|
| ✅ Core types | `Message` (string or multi-modal `ContentPart[]` content), `ToolCall`, `ToolResult`, `StreamChunk` (8-way union incl. `reasoning-delta`), `Provider`, `ChatOptions` (incl. generation params, `stream: false`), lifecycle states — `packages/core/src/types.ts` |
| ✅ SSE parser | Low-level SSE parsing: `parseSSEStream()` — handles partial lines (including mid-UTF-8-byte splits, via a persisted streaming `TextDecoder`), CR/LF/CRLF, comments, multi-line data, mid-stream abort via `AbortSignal` — `packages/core/src/stream/sse-parser.ts` |
| ✅ Chunk decoder | Typed chunk decoding: `readStreamChunks()` — auto-detects provider format via adapter registry (OpenAI, Anthropic, Gemini, CogniKit), decodes parallel tool calls and multiple completion choices/candidates per event, resolves Anthropic's tool-call/delta ID correlation — `packages/core/src/stream/chunk-decoder.ts` |
| ✅ Streaming pipeline | `runChat()` push API (callbacks, auto-assembly, abort) + `streamChat()` pull API (async iterable). Fetch → retry → SSE decode, or non-streaming JSON decode when `stream: false` — `packages/core/src/stream/pipeline.ts` |
| ✅ Retry with backoff | Exponential backoff + full jitter, `Retry-After` header support (delta-seconds and HTTP-date), configurable retry predicates — `packages/core/src/stream/retry.ts` |
| ✅ Middleware system | Request/chunk/error interception, built-in auth + debug middleware — `packages/core/src/middleware.ts` |
| ✅ Request deduplication | In-flight request caching, chunk buffering for concurrent consumers — `packages/core/src/dedup.ts` |
| ✅ State machines | XState v5 chat and stream lifecycle machines (incl. reasoning buffer) — `packages/core/src/state/*.ts` |
| ✅ Provider adapters | Auto-detection of OpenAI, Anthropic (incl. extended thinking), Gemini, and CogniKit stream formats, plus non-streaming JSON response decoders — `packages/core/src/stream/adapters/*.ts`, `packages/core/src/stream/adapters/responses/*.ts` |
| ✅ Recorded-fixture testing | Contract tests replay real captured provider SSE bytes with no network access; a `fast-check` fuzz suite re-fragments those bytes at random byte offsets to catch chunk-boundary bugs — `packages/core/src/__tests__/{contract,fuzz,fixtures/recorded}/` |
| ✅ Tests | 270 tests across 21 files |

See `.changeset/*.md` for the detailed per-change writeups of the real-world-gap fixes above (parallel tool calls/multi-choice, extended thinking, multi-modal content, generation params + non-streaming mode, retry classification + `Retry-After`, tool-call/usage assembly + multi-turn `chatMachine` + stream cleanup) — each includes a `### Breaking Changes` section where applicable.

### Remaining in Phase 1

| # | Item | Status |
|---|------|--------|
| 10 | Push test coverage to 90%+ (measured at 82.4% statements with 270 tests on 2026-12-01) | 📋 |

---

## Package Map

CogniKit revolves around five flagship packages — `core`, `react`, `agents`, `devtools`, and `create-cognikit` — rather than many small ones. UI features (chat, tool-call rendering, artifacts, voice, markdown, citations) all live in `@cognikit/react`; agentic features (tool registry/execution, planning, memory, workflows, tracing) all live in `@cognikit/agents`; developer tooling and observability live in `@cognikit/devtools`. See [ADR 0003](./docs/adr/0003-package-boundaries.md) and [ROADMAP.md](./ROADMAP.md) for the full rationale.

```
cognikit/
├── apps/
│   ├── docs/             # Documentation site (Vite + React)
│   └── playground/       # Interactive demo app (Vite + React)
├── packages/
│   ├── core/             # ✅ ACTIVE — @cognikit/core (types, streaming, pipeline)
│   ├── react/            # 📋 TODO — @cognikit/react (hooks, components, all UI)
│   ├── agents/           # 📋 TODO — @cognikit/agents (tool calling, planning, memory, workflows)
│   ├── devtools/         # 📋 TODO — @cognikit/devtools (inspector, debugger, observability)
│   ├── utils/            # 📋 — @cognikit/utils (internal-only helpers)
│   ├── shared/           # 📋 — @cognikit/shared (internal-only, private)
│   ├── eslint-config/    # Internal shared ESLint config
│   └── tsconfig/         # Internal shared TS config
├── docs/
│   ├── adr/              # Architecture Decision Records
│   ├── architecture/     # Architecture docs
│   └── contributing/     # Contributor guides
└── .github/workflows/    # CI/CD (ci.yml: lint/typecheck/test/build/changeset-check/size; preview-docs.yml)
```

`create-cognikit`, the fifth flagship package (a CLI, not a `packages/*` library), does not exist yet — it ships in Phase 5 of the roadmap.

---

## Development Conventions

### Module System

All internal imports use `.js` extensions — this is **required** by
`moduleResolution: "bundler"` and is the standard pattern for modern
TypeScript monorepos. TypeScript compiles `.ts` → `.js` without rewriting
import paths, so imports must reference the output format.

```ts
// ✅ Correct
import { streamChat } from './stream/pipeline.js';
import type { Message } from './types.js';

// ❌ Wrong — will break at runtime
import { streamChat } from './stream/pipeline';
import { Message } from './types.ts';
```

### Export Convention

- **Named exports only** — no `export default` (enforced by `verbatimModuleSyntax`)
- **Barrel files** — `index.ts` re-exports public API; internal modules are not exported
- **Type-only exports** — use `export type { ... }` for type re-exports

### Package Dependencies

- `@cognikit/core` has **one runtime dependency** (`xstate` for state machines)
- Framework packages (`@cognikit/react`) mark `react` as `peerDependency`
- Inter-package deps use `"workspace:*"` protocol

### Commit Convention

Follow [Conventional Commits](https://www.conventionalcommits.org/):
```
feat(core): add SSE parser with incremental parsing
fix(react): handle empty messages array in useChat
docs(repo): update contributing guide
chore(core): bump TypeScript to 5.8
test(core): add pipeline integration tests
```

### Testing

- Framework: Vitest
- Test files: `src/__tests__/*.test.ts`
- Test naming: `describe('Module', () => { it('does X', ...) })`
- Run: `pnpm --filter @cognikit/core test`
- Run all: `pnpm test`

---

## Useful Commands

```bash
# Development
pnpm dev                         # Dev mode across all packages

# Building
pnpm build                       # Build all packages
pnpm --filter @cognikit/core build  # Build core only

# Testing
pnpm test                        # Run all tests
pnpm --filter @cognikit/core test   # Run core tests
pnpm --filter @cognikit/core test:watch  # Watch mode

# Type checking
pnpm typecheck                   # Check all packages
pnpm --filter @cognikit/core typecheck  # Check core only

# Linting & Formatting
pnpm lint                        # Lint all
pnpm format                      # Format all
pnpm check                       # Lint + format check

# Docs & Playground
pnpm docs:dev                    # Start docs site
pnpm playground:dev              # Start playground

# Versioning
pnpm changeset                   # Create a changeset
pnpm version                     # Consume changesets + bump versions

# Clean
pnpm clean                       # Remove dist + node_modules
```

---

## Architecture Principles

1. **Framework-agnostic core** — `@cognikit/core` has zero UI framework deps
2. **Headless components** — logic separated from presentation; BYO styling
3. **Type safety first** — discriminated unions, exhaustive switch, generics
4. **Error resilience** — malformed data becomes `ErrorChunk`, never crashes
5. **Tree-shakeable** — fine-grained exports; no barrel re-exports that defeat tree shaking
6. **Provider-agnostic** — no vendor-specific code; your backend routes to any model

### State Management

`@cognikit/core` ships two ways to consume a stream, for two different audiences —
don't try to unify them:

- `runChat()` — Promise-based, non-framework convenience API. Accumulates text
  internally purely to build its own `ChatResponse` return value.
- `chatMachine` / `streamMachine` (`packages/core/src/state/*.ts`) — XState v5
  machines exposing full lifecycle state (loading/error/retry). **This is the
  intended state store for `@cognikit/react`'s future `useChat` hook** — build
  it by dispatching `SEND`/`CHUNK`/`DONE`/`ERROR`/`ABORT` events while iterating
  `streamChat()`, not by wrapping `runChat()`.

For more detail, see:
- [DESIGN_PRINCIPLES.md](./DESIGN_PRINCIPLES.md)
- [API_GUIDELINES.md](./API_GUIDELINES.md)
- [docs/architecture/overview.md](./docs/architecture/overview.md)

---

## What To Work On Next

1. **Push core test coverage to 90%+** — Phase 1, item 10
2. **Start Phase 2** — `useChat` hook in `@cognikit/react`

---

**Last Updated**: 2026-07-24
**Current Phase**: 1 (Core Runtime) — 12/13 items complete
