# Architecture Overview

This document provides a comprehensive overview of the CogniKit architecture — how packages are organized, how they interact, how the code is built and tested, and the design principles that guide every technical decision.

---

## Table of Contents

1. [Monorepo Structure](#monorepo-structure)
2. [Package Dependency Graph](#package-dependency-graph)
3. [Build Pipeline](#build-pipeline)
4. [Testing Strategy](#testing-strategy)
5. [How Packages Interact](#how-packages-interact)
6. [Module Resolution Strategy](#module-resolution-strategy)
7. [Bundle Strategy](#bundle-strategy)
8. [Configuration Philosophy](#configuration-philosophy)
9. [Future Directions](#future-directions)

---

## Monorepo Structure

> Only `@cognikit/core` is implemented today. Every other package below is a scaffold (`export const VERSION = '0.0.0'`) waiting on its `ROADMAP.md` phase — the tree shows the target file layout for each, not current content.

```
cognikit/
│
├── apps/                              # Applications (not published)
│   ├── docs/                          # Documentation site (Vite + React)
│   │   ├── src/
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── playground/                    # Interactive playground (Vite + React)
│       ├── src/
│       ├── package.json
│       └── tsconfig.json
│
├── packages/                          # Library packages (published to npm)
│   ├── core/                          # @cognikit/core — the only implemented package
│   │   ├── src/
│   │   │   ├── index.ts              # Public API barrel
│   │   │   ├── types.ts              # Message, StreamChunk, ChatOptions, etc.
│   │   │   ├── middleware.ts         # Request/chunk/error middleware system
│   │   │   ├── dedup.ts              # Concurrent-request deduplication
│   │   │   ├── content.ts            # getTextContent() multi-modal helper
│   │   │   ├── state/                # XState v5 chat + stream lifecycle machines
│   │   │   │   ├── chat-machine.ts
│   │   │   │   └── stream-machine.ts
│   │   │   └── stream/                # Streaming pipeline
│   │   │       ├── pipeline.ts       # runChat() / streamChat() orchestration
│   │   │       ├── sse-parser.ts     # Raw SSE parsing
│   │   │       ├── chunk-decoder.ts  # SSE event → typed StreamChunk
│   │   │       ├── retry.ts          # Backoff + retry classification, Retry-After parsing
│   │   │       ├── adapters/         # OpenAI / Anthropic / Gemini / CogniKit SSE decoders
│   │   │       └── adapters/responses/  # Non-streaming (stream: false) JSON decoders
│   │   ├── src/__tests__/            # Co-located unit tests (see ADR 0007)
│   │   │   ├── fixtures/recorded/    # Captured provider SSE bytes, per scenario
│   │   │   ├── contract/             # Replays recorded fixtures through the real parser (no network)
│   │   │   └── fuzz/                 # fast-check: re-fragments recorded bytes at random offsets
│   │   ├── scripts/record-fixtures.ts  # Live-recording script — never run in CI, manual only
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   ├── react/                         # @cognikit/react — hooks/bindings (scaffold)
│   ├── tools/                         # @cognikit/tools — tool/function calling (scaffold)
│   ├── agents/                        # @cognikit/agents — agent orchestration (scaffold)
│   ├── streaming/                     # @cognikit/streaming — standalone stream utils (scaffold)
│   ├── chat/                          # @cognikit/chat — chat UI (scaffold)
│   ├── voice/                         # @cognikit/voice — voice I/O (scaffold)
│   ├── artifacts/                     # @cognikit/artifacts — generative artifacts (scaffold)
│   ├── markdown/                      # @cognikit/markdown — markdown rendering (scaffold)
│   ├── citations/                     # @cognikit/citations — citation tracking (scaffold)
│   ├── devtools/                      # @cognikit/devtools — inspector/debugger (scaffold)
│   ├── analytics/                     # @cognikit/analytics — usage telemetry (scaffold)
│   ├── observability/                 # @cognikit/observability — OpenTelemetry (scaffold)
│   ├── utils/                         # @cognikit/utils — general utilities (scaffold)
│   ├── shared/                        # @cognikit/shared — internal-only, private (scaffold)
│   ├── eslint-config/                 # @cognikit/eslint-config — shared flat ESLint config
│   └── tsconfig/                      # @cognikit/tsconfig — shared tsconfig presets (base + react)
│
├── examples/                          # Standalone example applications (currently README-only stubs)
│   ├── nextjs-chat/
│   ├── streaming-demo/
│   ├── tool-calling/
│   └── voice-agent/
│
├── docs/                              # Documentation
│   ├── adr/                           # Architecture Decision Records
│   ├── architecture/                  # Architecture documentation
│   └── contributing/                  # Contribution guides
│
├── .changeset/                        # Changesets configuration
│   └── config.json
│
├── .github/                           # GitHub-specific configuration
│   └── workflows/
│       ├── ci.yml                     # Main CI pipeline (lint, typecheck, test, build, changeset-check, size)
│       └── preview-docs.yml           # Docs site preview build
│
├── turbo.json                         # Turborepo pipeline definition
├── pnpm-workspace.yaml                # pnpm workspace definition
├── package.json                       # Root package.json (scripts, devDeps)
├── tsconfig.base.json                 # Shared TypeScript root config
├── eslint.config.mjs                  # Root ESLint flat config (imports @cognikit/eslint-config)
├── biome.json                         # Biome — primary linter/formatter
├── .gitignore
├── .npmrc
├── LICENSE
└── README.md
```

---

## Package Dependency Graph

The real dependency graph is flatter than a strict N-layer model: `@cognikit/core` is the only foundation package, and feature/framework packages depend on it directly (see [ADR 0003](./adr/0003-package-boundaries.md) for the full rationale and history — an earlier draft of this ADR proposed an intermediate `runtime` layer that was never built).

```
                              @cognikit/core
                 (protocol types, streaming, state machines)
        ┌──────────┬───────────┬────────────┬──────────────┐
        │          │           │            │              │
        ▼          ▼           ▼            ▼              ▼
   @cognikit/  @cognikit/  @cognikit/  @cognikit/     (leaves, no
     react       tools     analytics  observability   internal deps:
        │          │                                  streaming, utils,
        │          ▼                                  shared)
        │     @cognikit/agents ◄───── @cognikit/streaming
        │
  ┌─────┼────────┬──────────┬─────────────┐
  ▼     ▼        ▼          ▼             ▼
 chat  voice  devtools   markdown     citations
                              │
                              ▼
                         @cognikit/artifacts
```

### Package Roles

| Group | Packages | Responsibility | Key Constraint |
|---|---|---|---|
| **Foundation** | `@cognikit/core` | Protocol types, streaming pipeline, state machines that every other package builds on. | Zero framework knowledge, one external dependency (`xstate`). Must work in Node.js, browser, and edge runtimes. |
| **Non-UI features** | `@cognikit/tools`, `@cognikit/agents`, `@cognikit/streaming`, `@cognikit/analytics`, `@cognikit/observability`, `@cognikit/utils` | Framework-agnostic capabilities depending only on `core` (and, for `agents`, also `tools`/`streaming`). | No framework dependencies. |
| **Framework binding** | `@cognikit/react` | Adapts `core` to React hooks. | Peer-depends on `react`; must not contain provider-specific protocol logic. |
| **UI features** | `@cognikit/chat`, `@cognikit/voice`, `@cognikit/devtools`, `@cognikit/markdown`, `@cognikit/citations`, `@cognikit/artifacts` | Build on `react` (and `core` where needed) for a specific UI surface. | Peer-depends on `react`; depends on `react`/`core`, never the other way around. |

### Dependency Rules

1. **Downward only.** UI feature packages can depend on `@cognikit/react` and `@cognikit/core`; `@cognikit/react` and `@cognikit/core` never depend back on a feature package.
2. **Direct dependency on `core` is fine.** There is no mandatory intermediate layer — a package depends on `core` directly if it needs core's types/streaming, and additionally on `react` if it renders UI.
3. **Peer dependencies.** Framework packages (`react`, and everything depending on it) declare `react` as a peer dependency, not a direct dependency. The consumer provides the React version.
4. **No circular dependencies.** Enforced by pnpm's strict resolution — a package cannot import from a workspace package it hasn't declared as a dependency.

---

## Build Pipeline

> **Current status:** `@cognikit/core` — the only implemented package — builds via plain `tsc -b` (project references, declaration output) and ships ESM only; there's no bundler and no CJS output today. The tsup-based, dual-ESM/CJS pipeline described below is the target for feature/framework packages (`@cognikit/react`, `@cognikit/chat`, etc.) once they're implemented — none of them have a real build yet.

### Overview

The build pipeline transforms TypeScript source into distributable JavaScript, type declarations, and (for framework packages) React/Vue/Svelte components.

```
Source (TypeScript)
    │
    ▼
┌─────────────────────────────────────┐
│  1. TypeScript Compilation (tsc)     │
│     • Type checking                  │
│     • Declaration file generation    │
│     • Project references            │
└──────────────┬──────────────────────┘
               │
               ▼
┌─────────────────────────────────────┐
│  2. Bundling (tsup / esbuild)        │
│     • ESM output (import/export)     │
│     • CJS output (require/module)    │
│     • Tree shaking                   │
│     • Minification (production only) │
└──────────────┬──────────────────────┘
               │
               ▼
┌─────────────────────────────────────┐
│  3. Output                           │
│     dist/                            │
│     ├── index.js      (CJS)         │
│     ├── index.mjs     (ESM)         │
│     └── index.d.ts    (Types)       │
└─────────────────────────────────────┘
```

### Tool: tsup (powered by esbuild)

We use [tsup](https://tsup.egoist.dev) as our bundler, which wraps esbuild with TypeScript support and declaration file generation. Key configuration:

```typescript
// packages/core/tsup.config.ts
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,                    // Generate .d.ts via tsc
  splitting: false,             // Single-file output per format
  sourcemap: true,
  clean: true,                  // Clean dist/ before build
  treeshake: true,
  minify: process.env.NODE_ENV === 'production',
  external: [                   // Don't bundle these
    'react',
    'react-dom',
    /^@cognikit\//,
  ],
});
```

### Dual Output: ESM + CJS

Every package produces both ESM and CJS output:

```jsonc
// package.json exports field
{
  "name": "@cognikit/chat",
  "type": "module",
  "main": "./dist/index.js",       // CJS entry
  "module": "./dist/index.mjs",    // ESM entry
  "types": "./dist/index.d.ts",    // TypeScript declarations
  "exports": {
    ".": {
      "import": {
        "types": "./dist/index.d.ts",
        "default": "./dist/index.mjs"
      },
      "require": {
        "types": "./dist/index.d.ts",
        "default": "./dist/index.js"
      }
    }
  }
}
```

The `exports` map ensures that bundlers and runtimes use the correct format. Node.js resolves `import` statements to the ESM build and `require()` calls to the CJS build. TypeScript resolves the declaration file regardless of format.

### Build Order

Turborepo manages build order automatically. `turbo.json` declares:

```jsonc
{
  "tasks": {
    "build": {
      "dependsOn": ["^build"],  // Build dependencies first
      "outputs": ["dist/**"],
      "cache": true
    }
  }
}
```

This means the build order is:

1. `@cognikit/core` (no dependencies)
2. `@cognikit/runtime`, `@cognikit/devtools`, `@cognikit/observability` (depend on `core`)
3. `@cognikit/chat`, `@cognikit/completion`, `@cognikit/thread` (depend on `runtime`)
4. `@cognikit/react` (depends on feature packages)

### Caching

Turborepo caches build outputs. If the source files, dependencies, and environment haven't changed, the build is skipped and the cached `dist/` is restored. In CI, cache hits reduce build time from minutes to seconds.

---

## Testing Strategy

> **Current status:** only `@cognikit/core` has real tests today (250 tests across 20 files). The levels below marked "not yet built" describe the intended shape for feature/framework packages once they exist — don't assume MSW, Playwright, or `expect-type` are wired into this repo; they aren't dependencies anywhere in it yet.

### Test Levels

| Level | Tool | Scope | Location | Status |
|---|---|---|---|---|
| **Unit** | Vitest | Individual functions/adapters/state machines | `packages/*/src/__tests__/*.test.ts` (co-located, see [ADR 0007](./adr/0007-folder-structure.md)) | ✅ built (`core`) |
| **Contract** | Vitest, no network | Replays real captured provider SSE bytes through the real parser/decoder and snapshot-asserts the result — catches provider wire-format drift that hand-written fixtures can't | `packages/core/src/__tests__/contract/*.test.ts` + `fixtures/recorded/` | ✅ built (`core`) |
| **Fuzz** | Vitest + `fast-check` | Re-fragments the same recorded fixture bytes at randomized/pathological byte offsets (mid-UTF-8-char splits, one-byte-at-a-time) and asserts identical decoded output regardless of how the network happened to chunk it | `packages/core/src/__tests__/fuzz/*.fuzz.test.ts` | ✅ built (`core`) |
| **Component** | Vitest + React Testing Library | Headless component rendering, hook integration | `packages/react/src/__tests__/` | 📋 not yet built |
| **Type-Level** | `expect-type` (or similar) | TypeScript type correctness (no runtime needed) | TBD | 📋 not yet built |
| **End-to-End** | Playwright | Full browser scenarios, streaming, real APIs | TBD | 📋 not yet built |

### Unit Tests

Unit tests are the foundation. Every exported function, class, and adapter has unit tests covering:

- **Happy path.** The expected usage produces the expected result.
- **Edge cases.** Empty input, null/undefined, boundary values, large input.
- **Error states.** Network failures, malformed data, timeout, unrecognized wire formats.
- **Cleanup.** Aborted streams stop cleanly; no dangling timers/listeners.

Unit tests are fast (single-digit ms per test), deterministic, and run on every `git push` via CI (`pnpm test`).

### Contract Tests: why not just unit-test against hand-written fixtures?

Hand-written JSON/SSE fixtures are exactly right for testing parsing logic deterministically and cheaply — and `core`'s adapter unit tests (`src/__tests__/adapters/*.test.ts`) keep using them for that. The failure mode is relying on them as the *only* check against a real external wire format: the same person who writes the adapter also writes the fixture, so the test can confirm "the code matches what I believe the format is" while silently diverging from what OpenAI/Anthropic/Gemini actually send.

The contract tests close that gap for `@cognikit/core` specifically: `scripts/record-fixtures.ts` is a manual, never-in-CI script that makes real (billed) API calls against each provider's native streaming endpoint and captures the raw response bytes to `src/__tests__/fixtures/recorded/**/*.raw.sse`. The committed `contract/*.test.ts` tests replay those bytes with no network access — a real provider format change surfaces as a snapshot diff a maintainer has to consciously accept, rather than silent breakage. This is necessary, not sufficient: there's no way to detect provider drift automatically without live calls in CI (deliberately out of scope — costs money, needs secrets), so someone still has to periodically re-run the recording script and review the diff.

### Test Configuration

Tests are configured via `vitest.workspace.ts` at the root:

```typescript
// vitest.workspace.ts
import { defineWorkspace } from 'vitest/config';

export default defineWorkspace(['packages/*']);
```

Each package configures Vitest independently in its own `vitest.config.ts` — there is no shared base config today; `@cognikit/core`'s is intentionally minimal (`{ test: { globals: true } }`). Coverage thresholds are not currently enforced by any package's Vitest config; see Phase 1 item 10 in [AGENTS.md](../../AGENTS.md) for the open follow-up to measure and gate on coverage.

---

## How Packages Interact

> `@cognikit/react` and everything above it are not implemented yet. The example below shows the real, current `@cognikit/core` API; the `useChat` sketch after it shows the intended (not yet built) integration point.

### Consuming `@cognikit/core` directly today

`@cognikit/core` exposes a push-based, Promise-returning entry point (`runChat`) built on a lower-level async-generator pipeline (`streamChat`), typed `StreamChunk`s, and a middleware system for cross-cutting concerns like auth:

```typescript
import { runChat, authMiddleware, type StreamChunk } from '@cognikit/core';

const { abort, done } = runChat({
  api: '/api/chat',
  messages: [{ id: '1', role: 'user', content: 'Hello!' }],
  middleware: [authMiddleware(myToken)],
  onChunk(chunk: StreamChunk) {
    if (chunk.type === 'text-delta') {
      process.stdout.write(chunk.textDelta);
    }
  },
  onFinish(response) {
    console.log('\nDone:', response.finishReason, response.usage);
  },
  onError(error) {
    console.error('Chat failed:', error.message);
  },
});

// Later, e.g. on user cancel:
abort();
await done.catch(() => {});
```

Under the hood, `runChat` → `streamChat` → fetch (with retry/backoff) → `readStreamChunks` (SSE parsing + provider-format auto-detection via the adapter registry) → chunk middleware → your callbacks. See `packages/core/src/stream/pipeline.ts` for the full orchestration.

The adapter registry auto-detects 4 response formats, tried in order — OpenAI, Anthropic, Gemini, and a CogniKit-native format purpose-built for custom backends (`packages/core/src/stream/adapters/cognikit.ts`) — regardless of format, `@cognikit/core` always sends one fixed request body shape to `api`. See the core README's [Connecting Your Own Backend](../../packages/core/README.md#connecting-your-own-backend) for the full request/response contract.

### Planned: `@cognikit/react`'s `useChat` on top of the chat state machine

`@cognikit/core` ships `chatMachine` (XState v5, `packages/core/src/state/chat-machine.ts`) specifically so a framework binding can expose full lifecycle state (loading/error/retry) instead of re-deriving it. The intended shape (not yet implemented):

```typescript
// packages/react/src/hooks/use-chat.ts (planned)
import { useActor } from '@xstate/react';
import { chatMachine, streamChat, type Message } from '@cognikit/core';

export function useChat({ api }: { api: string }) {
  const [state, send] = useActor(chatMachine);

  const sendMessage = async (messages: Message[]) => {
    send({ type: 'SEND', messages });
    try {
      for await (const chunk of streamChat({ api, messages })) {
        send({ type: 'CHUNK', chunk });
      }
      send({ type: 'DONE' });
    } catch (err) {
      send({ type: 'ERROR', error: (err as Error).message });
    }
  };

  return { streamBuffer: state.context.streamBuffer, error: state.context.error, sendMessage };
}
```

This is the pattern referenced in [AGENTS.md](../../AGENTS.md)'s "State Management" note: build `useChat` on `chatMachine`, not by wrapping `runChat()`.

---

## Module Resolution Strategy

### TypeScript Configuration

The root `tsconfig.base.json` provides shared compiler options:

```jsonc
{
  "compilerOptions": {
    // Module resolution
    "module": "ESNext",
    "moduleResolution": "bundler",
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],

    // Strictness
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": false,
    "noUnusedLocals": true,
    "noUnusedParameters": true,

    // Output
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "outDir": "${configDir}/dist",
    "rootDir": "${configDir}/src",

    // Interop
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,

    // Project references
    "composite": true,
    "incremental": true
  }
}
```

Key decisions:

- **`moduleResolution: "bundler"`** — This modern resolution mode (TypeScript 5.0+) understands `package.json` `exports` maps and resolves ESM/CJS entry points correctly. It's the recommended mode for library packages consumed by bundlers (Vite, Webpack, Turbopack).
- **`verbatimModuleSyntax: true`** — Prevents type-only imports from being elided in a way that changes runtime behavior. Aligns with ESM semantics.
- **`composite: true`** — Enables TypeScript project references for incremental builds across packages.

### ESM-First

We are an **ESM-first** project. The `type` field in every `package.json` is `"module"`. CJS is generated for backward compatibility, but internal development and consumption should always use ESM.

This means:

- Use `import`/`export` syntax everywhere.
- Use `.js` extensions in relative imports (as required by ESM spec): `import { foo } from './utils.js'` — TypeScript resolves this to `./utils.ts` at compile time.
- Avoid `require()`, `module.exports`, and `__dirname` in all new code.

---

## Bundle Strategy

### Dual Output

Every published package ships both ESM and CJS:

```
dist/
├── index.js       # CJS (for legacy Node.js consumers)
├── index.mjs      # ESM (for modern bundlers and Node.js)
└── index.d.ts     # TypeScript declarations
```

The `.mjs` extension is used for ESM to ensure unambiguous resolution in Node.js, even when the consumer's `package.json` has `"type": "commonjs"`.

### Tree Shaking

We design for optimal tree shaking at multiple levels:

1. **Package level.** Consumers only install the packages they import from. `@cognikit/chat` does not pull in `@cognikit/completion`.
2. **Barrel export level.** The `index.ts` file only re-exports public symbols. Internal modules are not exported and cannot be imported by consumers.
3. **Bundler level.** esbuild/tsup marks all exports with `/*#__PURE__*/` annotations where applicable. Side-effect-free modules are declared in `package.json` `sideEffects: false`.

### Size Budgets

We enforce bundle size budgets via [`size-limit`](https://github.com/ai/size-limit):

| Package | ESM Size Limit (brotli, with dependencies) | Status |
|---|---|---|
| `@cognikit/core` | < 18 KB | **Measured and enforced in CI** (actual: ~14.9 KB, driven mostly by the `xstate` dependency) |
| `@cognikit/react` | < 15 KB | Not yet measured — package is a scaffold |
| `@cognikit/chat` | < 10 KB | Not yet measured — package is a scaffold |
| `@cognikit/tools` | < 8 KB | Not yet measured — package is a scaffold |
| `@cognikit/agents` | < 12 KB | Not yet measured — package is a scaffold |
| `@cognikit/devtools` | < 20 KB | Not yet measured — package is a scaffold |
| `@cognikit/observability` | < 12 KB | Not yet measured — package is a scaffold |

These budgets are enforced in CI via the `size` job in `.github/workflows/ci.yml`, using `size-limit`. A PR that exceeds a budget cannot be merged without explicit approval and justification (either raising the budget or trimming the dependency that caused the regression).

> **Current status:** only `@cognikit/core`'s ESM budget is actually checked today — it's the only implemented package, and it currently ships ESM only (see Module Resolution Strategy above), so there's no CJS output to measure. The other packages' budgets above are placeholders; measure and tighten them once each package is implemented and produces a real build — add a `size-limit` entry to that package's `package.json` and a corresponding step in the `size` CI job as part of implementing it.

### External Dependencies

Framework packages (`@cognikit/react`) mark `react` and `react-dom` as external. They are never bundled into the output — the consumer provides them. This avoids duplicate React instances and reduces bundle size.

All `@cognikit/*` workspace dependencies are also marked as external. Each package bundles only its own source code.

---

## Configuration Philosophy

### Single Root Config, Per-Package Overrides

We follow a **convention over configuration** approach:

1. **Root-level configuration** provides sensible defaults for all packages: `tsconfig.base.json`, `eslint.config.mjs`, `vitest` base config, `turbo.json`.
2. **Per-package overrides** extend or override the root config only when necessary. Most packages have a simple `tsconfig.json` that extends the base:

```jsonc
// packages/chat/tsconfig.json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src"],
  "references": [
    { "path": "../runtime" }
  ]
}
```

### Why Not Per-Package Config Proliferation?

Some monorepo tools (notably Nx) encourage per-package configuration files (`project.json`, per-package ESLint configs, per-package Turbo tasks). We deliberately avoid this for two reasons:

1. **Consistency.** If every package inherits from the root, all packages are consistent. Per-package configs allow drift.
2. **Cognitive load.** A contributor should not need to read 10 configuration files to understand how the project is built. One root config, plus a minimal per-package override, is the sweet spot.

### Tooling Configuration Map

| Tool | Root Config | Per-Package Override |
|---|---|---|
| TypeScript | `tsconfig.base.json` | `packages/*/tsconfig.json` (extends base) |
| ESLint | `eslint.config.mjs` | `packages/*/eslint.config.mjs` (rarely needed) |
| Vitest | `vitest.workspace.ts` + `tooling/vitest/base.config.ts` | `packages/*/vitest.config.ts` (for env-specific settings) |
| Turborepo | `turbo.json` | None (pipeline is global) |
| Prettier | `tooling/prettier/index.mjs` | None (formatting is global) |
| Changesets | `.changeset/config.json` | None (versioning strategy is global) |

---

## Future Directions

The architecture is designed to accommodate future growth. These are areas we anticipate evolving, not commitments we are making today.

### WebSocket and Bidirectional Streaming

The current runtime supports unidirectional SSE streams. The `StreamReader` interface in `@cognikit/core` is designed to accommodate bidirectional protocols. A future `@cognikit/runtime` could add `WebSocketReader` and `WebTransportReader` implementations without changing the feature packages or React bindings.

### Edge Runtime Support

`@cognikit/core` and `@cognikit/runtime` are already designed to work in edge runtimes (Cloudflare Workers, Vercel Edge, Deno Deploy) because they use only Web Standard APIs (`fetch`, `ReadableStream`, `TextDecoder`). As edge AI inference becomes more common, we may add an `@cognikit/edge` package with edge-specific optimizations.

### React Server Components (RSC) Integration

React Server Components offer a new paradigm for data fetching. A future `@cognikit/react` version may export Server Component-compatible primitives that stream AI responses directly into the server-rendered HTML, with client-side hydration for interactivity.

### Additional Framework Bindings

The layered architecture makes adding new framework bindings mechanical:

- `@cognikit/vue` — Vue 3 composables wrapping the same feature packages.
- `@cognikit/svelte` — Svelte 5 runes/stores wrapping the same feature packages.
- `@cognikit/solid` — SolidJS signals and primitives.

Each binding is approximately 500-1000 lines of glue code, plus tests and documentation.

### Plugin Marketplace

The event bus in `@cognikit/core` and the devtools/observability packages establish a plugin-like architecture. In the future, we may formalize a plugin API that allows third-party developers to build extensions (custom stream readers, custom message processors, custom rendering components) that integrate with CogniKit.

### WASM-Accelerated Processing

For performance-critical path (stream parsing, token counting), a future `@cognikit/core` may offload work to WebAssembly modules. The `StreamReader` interface is designed to abstract away the underlying implementation, making such a transition transparent to consumers.

---

## References

- [ADR 0001: Use Turborepo](./adr/0001-use-turborepo.md)
- [ADR 0002: Use pnpm](./adr/0002-use-pnpm.md)
- [ADR 0003: Package Boundaries](./adr/0003-package-boundaries.md)
- [ADR 0004: Release Strategy](./adr/0004-release-strategy.md)
- [ADR 0005: Versioning Strategy](./adr/0005-versioning-strategy.md)
- [ADR 0006: API Design Philosophy](./adr/0006-api-design-philosophy.md)
- [ADR 0007: Folder Structure](./adr/0007-folder-structure.md)

---

*Last updated: 2026-07-23*
