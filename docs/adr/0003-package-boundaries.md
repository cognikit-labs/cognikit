# ADR 0003: Package Boundaries and Dependency Topology

- **Status:** Superseded by [ADR 0008](./0008-bring-your-own-backend.md) (2026-12-01)
- **Date:** 2025-07-16
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** [ADR 0008](./0008-bring-your-own-backend.md)

> **Superseded (2026-12-01):** CogniKit now focuses on apps that bring their own backend. Only `@cognikit/core` and `@cognikit/react` exist; `@cognikit/agents` is dropped and other packages are created only when they have code. This ADR is kept as a record of the earlier plan.

> **2026-07-23 amendment:** the original version of this ADR proposed an intermediate `@cognikit/runtime` layer and three feature packages named `@cognikit/chat`, `@cognikit/completion`, and `@cognikit/thread` sitting on top of it. That specific topology was never implemented. What actually shipped at the time was a flatter structure — feature and framework packages depending directly on `@cognikit/core` (and on `@cognikit/react` where they're UI-bound) — with the package set evolved to match `ROADMAP.md`'s phases (`tools`, `agents`, `artifacts`, `voice`, `markdown`, `citations`, `devtools`, `analytics`, `observability`, `streaming`, `utils`, `shared`) rather than the original `chat`/`completion`/`thread` split. That revision documented the topology as it stood on 2026-07-23. It did not hold for long — see the amendment immediately below.
>
> **2026-07-24 amendment:** the fourteen-feature-package topology documented above never got past the scaffold stage (every package except `@cognikit/core` was still `export const VERSION = '0.0.0'`), and reviewing the roadmap ahead of real implementation work made the cost concrete before it was locked in by real code: fourteen `package.json`/`tsconfig.json`/changelog/test-suite sets to maintain, a dependency graph six packages deep in places (`core` → `tools`/`streaming` → `agents`; `core` → `react` → `chat`/`voice`/`devtools`/`markdown`/`citations` → `artifacts`), and a public package list that asked a first-time visitor to figure out which of fifteen `@cognikit/*` packages they needed before writing a line of code. This is exactly the failure mode the "Coarse-Grained Packages" alternative (below) predicted and that this ADR's original Consequences section under-weighted ("mitigated by Turborepo and consistent tooling configuration" undersells fourteen-plus packages worth of *conceptual* surface area, which tooling can't reduce). We are consolidating to **five flagship packages** — `@cognikit/core`, `@cognikit/react`, `@cognikit/agents`, `@cognikit/devtools`, and `create-cognikit` (a CLI, not a library) — before any of the removed packages had real implementations to migrate, so this is a roadmap and packaging correction, not a breaking change to shipped code. The Decision, Package Map, Dependency Graph, Rationale, and Consequences sections below describe the topology as revised; the "Coarse-Grained Packages" entry in Alternatives Considered now reflects the alternative actually chosen.

---

## Context

CogniKit provides primitives for building AI-powered user interfaces. The library spans multiple dimensions: a framework-agnostic core, reactive state management, framework-specific bindings (React, eventually Vue and Svelte), agentic capabilities (tool calling, planning, memory), and developer tooling. Packaging these concerns correctly is critical to:

- **Tree-shakeability.** Consumers must not pay the bundle-size cost for code they don't use. If the React bindings are in the same package as Vue bindings, every React consumer downloads Vue code.
- **Versioning independence.** A breaking change in the React bindings must not force a major version bump of the core, and vice versa. Package-level versioning allows each surface area to evolve at its own pace.
- **Framework agnosticism.** The core logic (state machines, streaming parsers, protocol handlers) must be usable without any framework dependency whatsoever. This is enforced by the package boundary.
- **Clear ownership.** Each package should have a single, well-defined purpose. Contributors should be able to understand a package's scope by reading its name.
- **A legible package list.** A consumer deciding what to install, and a contributor deciding where a change belongs, should each be able to answer that question from a short list — not a table of fifteen names that requires cross-referencing a dependency graph to understand.

## Decision

**CogniKit is organized around a small number of flagship packages, each owning a coherent area of responsibility, rather than a package per feature.**

Specifically:

1. `@cognikit/core` contains framework-agnostic primitives: types, the streaming pipeline (SSE parsing, chunk decoding, provider adapters, retry, middleware, request dedup), and XState-based lifecycle state machines. It has no internal workspace dependencies and exactly one external runtime dependency (`xstate`). No UI, no React, no voice, no artifacts.
2. `@cognikit/react` is the primary package most users install. It owns **everything UI**: hooks (`useChat`, `useThread`, `useToolCall`, `useArtifact`, `useVoice`) and components (`ChatMessages`, `ChatMessage`, `ChatInput`, `ChatProvider`, `ToolCallRenderer`, `ArtifactCard`, `ArtifactViewer`, `VoiceRecorder`), plus persistence, accessibility, markdown rendering, citations rendering, scroll management, and tool/artifact rendering. It depends on `@cognikit/core` and peer-depends on `react`. What used to be separate `chat`, `voice`, `artifacts`, `markdown`, and `citations` packages are now all part of this one package's scope.
3. `@cognikit/agents` owns **everything agentic**: tool registry, tool execution, Zod schema validation, planning, memory, workflows, human approval, multi-step execution, and tracing. Tool calling is treated as an agent capability, not an independent package — registering and invoking a tool is the smallest unit of agent behavior and shares infrastructure with the larger agent loop. It is framework-agnostic and depends only on `@cognikit/core`. What used to be separate `tools`, `streaming` (the standalone-utilities package, not `core`'s own streaming pipeline), and `agents` packages are now this one package.
4. `@cognikit/devtools` owns developer tooling: inspector, streaming debugger, latency/token-usage/cost analysis, request timeline, state-machine visualization, and tool-call visualization. Observability (metrics, tracing infrastructure) lives here for now rather than as its own package — see Alternatives Considered for when that might change. It depends on `@cognikit/core` and peer-depends on `react` for its UI surface. What used to be separate `devtools` and `observability` packages are now this one package.
5. `create-cognikit` is a CLI for bootstrapping new projects (templates: Chat, Voice Assistant, Tool Calling, Research Agent, Minimal). It is not a library any of the other four packages depend on — it scaffolds projects that depend on them.
6. `@cognikit/shared` holds internal-only utilities shared across packages in this workspace; it is marked `private` and never published. `@cognikit/utils` holds general-purpose helpers; it is technically publishable but is not presented as a public package in documentation or the roadmap.
7. Example/demo applications, when built, live under `apps/` as regular workspace members and are not published — see [ADR 0007](./0007-folder-structure.md)'s 2026-07-24 amendment for why this moved from a previously-planned standalone `examples/` directory.

### Package Map

| Package | Directory | Description | Framework-Agnostic | Dependencies |
|---|---|---|---|---|
| `@cognikit/core` | `packages/core` | Types, streaming pipeline, provider adapters, middleware, retry, state machines | Yes | None (only external dep: `xstate`) |
| `@cognikit/react` | `packages/react` | All UI: chat, tool-call rendering, artifacts, voice, markdown, citations — hooks and components | No (React-specific) | `@cognikit/core`; peer `react` |
| `@cognikit/agents` | `packages/agents` | All agentic capability: tool registry/execution, Zod validation, planning, memory, workflows, human approval, tracing | Yes | `@cognikit/core` |
| `@cognikit/devtools` | `packages/devtools` | Developer tooling: inspector, streaming debugger, token usage/cost analysis, timeline, state visualization, observability | No (React-specific) | `@cognikit/core`; peer `react` |
| `create-cognikit` | *(not yet scaffolded)* | CLI for bootstrapping new CogniKit projects from templates | Yes | None (consumes the above at project-generation time, not as a runtime dependency) |
| `@cognikit/utils` | `packages/utils` | General-purpose utility functions (not presented as a public package) | Yes | — |
| `@cognikit/shared` | `packages/shared` | Internal-only shared utilities (`private`, never published) | Yes | — |

As of this revision, only `@cognikit/core` is implemented; `@cognikit/react`, `@cognikit/agents`, and `@cognikit/devtools` are scaffolded (a `VERSION` placeholder export) pending their `ROADMAP.md` phases, and `create-cognikit` does not exist yet.

### Dependency Graph (Direct Dependencies Only)

```
                              @cognikit/core
                 (types, streaming, provider adapters,
                    middleware, retry, state machines)
                 ┌────────────────┬────────────────┐
                 │                │                │
                 ▼                ▼                ▼
          @cognikit/react   @cognikit/agents   (leaves, no
       (chat, tool-call    (tool registry/       internal deps:
        rendering,          execution, Zod        utils, shared)
        artifacts, voice,   validation, planning,
        markdown,           memory, workflows,
        citations)          human approval,
                 │           tracing)
                 │                │
                 └────────┬───────┘
                          │ (dev-time introspection)
                          ▼
                  @cognikit/devtools
             (inspector, streaming debugger,
              token usage, observability)
```

`create-cognikit` is not part of this graph — it is a CLI that scaffolds new projects consuming these packages via `npm install`, not a runtime dependency of any of them.

Notes on the graph: `react` and `agents` are the only packages that depend directly on `core`. `devtools` depends on `core` directly and peer-depends on `react` for its inspector UI. `utils` and `shared` currently declare no internal dependencies.

## Rationale

### A Legible Package List

A consumer deciding what to install can now answer the question in one sentence: "install `@cognikit/react` for UI, add `@cognikit/agents` if you need tool calling or autonomous workflows, add `@cognikit/devtools` while developing." That was not true of the fourteen-package list — "do I need `@cognikit/chat` or `@cognikit/completion` or both" is not a question a new consumer should have to answer, especially when (as was the case here) some of those names existed only in documentation and had never shipped code.

### Independent Versioning, at a Coarser Grain

Each flagship package still follows its own semantic versioning journey via Changesets (ADR 0004) with independent versioning mode. `@cognikit/core`, being the foundation, will likely reach stability (1.0) before `@cognikit/react`, `@cognikit/agents`, or `@cognikit/devtools`. A breaking change in `@cognikit/react` (e.g., dropping support for React 18) does not force an unnecessary major bump on `@cognikit/core`. The grain is coarser than the original per-feature design — a breaking change to artifact rendering now bumps all of `@cognikit/react`, not just a hypothetical standalone `@cognikit/artifacts` — but this is the explicit trade-off described in Alternatives Considered below, and it was accepted because the finer grain's overhead outweighed its versioning precision at this project's current scale.

### Tree-Shaking at the Package Level, Still

Modern bundlers (esbuild, Vite, Turbopack, Webpack 5) perform dead-code elimination at the module level but cannot eliminate entire packages. A consumer who only needs `@cognikit/agents` never downloads, parses, or bundles `@cognikit/react` or `@cognikit/devtools` — the package-level boundary is unchanged by this revision, only the number of boundaries. Within `@cognikit/react`, tree-shaking of individual hooks/components (e.g., importing `useChat` without `VoiceRecorder`) now relies on named exports and bundler-level dead-code elimination (ADR 0006) rather than a package-level boundary, since chat and voice are no longer separate packages. This is a real trade-off, not a free consolidation — see Consequences.

### Framework-Agnosticism Enforced by the Boundary

`@cognikit/core` and `@cognikit/agents` have zero framework dependencies. They import from no React, Vue, Svelte, or Solid package. This is not a convention we hope developers will follow — it is enforced by the package boundary: if either package accidentally imported from `react`, pnpm's strict resolution would fail the build because `react` is not declared in its `package.json`.

This boundary gives us confidence that we can add Vue, Svelte, Solid, or any future framework binding without refactoring `@cognikit/core` or `@cognikit/agents`. They are framework-agnostic *by construction*, not by convention.

### Clear Ownership

Each flagship package has a single README, a single set of tests, and a single coherent area of responsibility. A contributor working on chat functionality, voice functionality, or citation rendering all know the same answer: `packages/react`. There is deliberately no finer-grained ambiguity to resolve — the trade-off is that `packages/react` is a bigger directory to orient in than `packages/chat` would have been alone, which the Consequences section below addresses directly.

## Consequences

### Positive

- **A short, legible public package list.** Five names instead of fifteen. Both installation ("what do I `npm install`?") and contribution ("where does this change belong?") map to an obvious answer far more often.
- **Independent evolution, at flagship grain.** Breaking changes are scoped to the flagship package where they occur, which is still far better isolation than a single monolithic package would give.
- **Efficient tree-shaking between flagship packages.** Bundle size across *packages* is minimized by architectural design; within a package, it now depends on module-level dead-code elimination (see Negative, below).
- **Framework safety.** `@cognikit/core` and `@cognikit/agents` are guaranteed to remain framework-agnostic.
- **Far less publishing and tooling overhead.** Five `package.json`/`tsconfig.json`/changelog/test-suite sets instead of fifteen-plus, with a corresponding reduction in Turborepo pipeline surface area and CI job count.
- **Caught before it cost anything.** Because every removed package was still a `VERSION`-only scaffold, this consolidation required no source migration, no consumer-facing deprecation, and no breaking release.

### Negative

- **Coarser tree-shaking within `@cognikit/react`.** A consumer who imports only `useChat` still downloads `@cognikit/react` as a package-level dependency; whether `VoiceRecorder` or Mermaid-diagram rendering actually end up in their bundle now depends entirely on module-level dead-code elimination (named exports, `sideEffects: false`) rather than a package boundary. This is a real regression in tree-shaking guarantees compared to the fine-grained design, accepted because the discoverability and maintenance cost of fifteen packages was judged worse in practice. If a specific feature inside `@cognikit/react` (e.g., voice) turns out to pull in a large dependency that most consumers don't want, splitting it back out remains an option — see the "Coarse-Grained Packages" alternative below for the criteria that would justify it.
- **Coarser versioning within each flagship package.** A patch to artifact rendering and a breaking change to voice input both land in the same `@cognikit/react` version bump if released together, whereas separate `artifacts`/`voice` packages could have version-bumped independently. Changesets still lets a PR touch `@cognikit/react` with whatever semver level is appropriate for the most significant change in that release.
- **Larger individual packages to navigate.** `packages/react` now covers chat, tool-call rendering, artifacts, voice, markdown, and citations in one directory tree instead of six. We mitigate this with clear subdirectory structure within each flagship package (e.g., `packages/react/src/{hooks,components}/{chat,artifacts,voice,...}/`) and per-area documentation, rather than per-area packages.
- **Publishing overhead, reduced but not eliminated.** Five packages must still be published independently to npm. Changesets automates version-bumping and changelog generation (ADR 0004); the `npm publish` step remains manual.

## Alternatives Considered

### Monolithic Single Package (e.g., `cognikit`)

**Pros:** One `package.json`, one publish, one changelog. Simplest possible distribution model.

**Cons:** Consumers download all code regardless of what they use. Framework-agnosticism is a convention, not an enforcement — easy to accidentally import React in core. All features share the same version number, so a breaking change in the React bindings forces a major bump on the entire library. Tree-shaking relies entirely on the bundler, which cannot eliminate framework-specific code if the consumer imports from the same package.

**Why rejected:** This contradicts our architectural goals of framework-agnosticism and package-level tree-shakeability between `core`, `react`, `agents`, and `devtools`. Those four still warrant separate packages even under the flagship-package model — the consolidation described in this ADR merged *feature* packages into flagship packages, not flagship packages into one.

### Coarse-Grained Packages (e.g., `@cognikit/core`, `@cognikit/react`, `@cognikit/vue`) — **Adopted 2026-07-24**

**Pros:** Fewer packages than the full per-feature split. Easier to manage at small scale. A short, legible package list for both consumers and contributors.

**Cons:** `@cognikit/react` grows to contain all React-facing feature logic (chat, artifacts, voice, markdown, citations), becoming a larger package. Versioning becomes coarser: a breaking change in voice input forces a `@cognikit/react` bump that also touches consumers who only use chat. Tree-shaking within the package relies on the bundler's dead-code elimination, which is less airtight than package-level separation.

**Why originally rejected, and why adopted instead:** The 2025-07-16 version of this ADR rejected this option, reasoning "we prefer to start with fine-grained packages and potentially coalesce later if the overhead proves unmanageable, rather than starting coarse and having to split packages (a breaking change)." The fine-grained design was scaffolded per that reasoning, and the overhead did prove unmanageable — see the 2026-07-24 amendment at the top of this document for the specifics (fourteen-plus scaffolds, a six-level-deep dependency chain, an illegible public package list). Critically, because nothing beyond scaffolds had been built, coalescing was not the breaking change the original ADR worried it would be. We are adopting this alternative now, with `@cognikit/agents` and `@cognikit/devtools` as additional flagship packages alongside `@cognikit/core` and `@cognikit/react` (rather than folding everything into just those two), to keep the framework-agnostic/agentic/developer-tooling boundaries the earlier design got right.

### Framework-Specific Packages Only (e.g., `@cognikit/react`, `@cognikit/vue`)

**Pros:** Each framework consumer gets exactly what they need.

**Cons:** The AI logic must be duplicated in each framework package, or a shared internal utility package must exist (which is effectively the framework-agnostic core we are proposing). Without a shared core, behavior diverges between framework bindings, leading to inconsistencies and duplication of bugs and fixes.

**Why rejected:** This is the anti-pattern we are explicitly avoiding. The framework-agnostic core is the architectural centerpiece of CogniKit.

---

## References

- [Turborepo: Package Structure Best Practices](https://turbo.build/repo/docs/handbook/sharing-code/internal-packages)
- [pnpm Workspace Protocol](https://pnpm.io/workspaces)
- [Radix UI: Multi-Package Architecture](https://www.radix-ui.com)
- [TanStack: Framework-Agnostic Core + Framework Adapters](https://tanstack.com)
