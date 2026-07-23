# ADR 0003: Package Boundaries and Dependency Topology

- **Status:** Accepted (amended 2026-07-23 — see note below)
- **Date:** 2025-07-16
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

> **2026-07-23 amendment:** the original version of this ADR proposed an intermediate `@cognikit/runtime` layer and three feature packages named `@cognikit/chat`, `@cognikit/completion`, and `@cognikit/thread` sitting on top of it. That specific topology was never implemented. What actually shipped is a flatter structure — feature and framework packages depend directly on `@cognikit/core` (and on `@cognikit/react` where they're UI-bound) — and the package set itself evolved to match `ROADMAP.md`'s phases (`tools`, `agents`, `artifacts`, `voice`, `markdown`, `citations`, `devtools`, `analytics`, `observability`, `streaming`, `utils`, `shared`) rather than the original `chat`/`completion`/`thread` split. This revision documents the topology that was actually built. The core rationale — package-per-feature, tree-shaking at the package level, framework-agnosticism enforced by the boundary — is unchanged and still holds.

---

## Context

CogniKit provides primitives for building AI-powered user interfaces. The library spans multiple dimensions: a framework-agnostic core, reactive state management, framework-specific bindings (React, eventually Vue and Svelte), developer tools, and observability. Packaging these concerns correctly is critical to:

- **Tree-shakeability.** Consumers must not pay the bundle-size cost for code they don't use. If the React bindings are in the same package as Vue bindings, every React consumer downloads Vue code.
- **Versioning independence.** A breaking change in the React bindings must not force a major version bump of the core, and vice versa. Package-level versioning allows each surface area to evolve at its own pace.
- **Framework agnosticism.** The core logic (state machines, streaming parsers, protocol handlers) must be usable without any framework dependency whatsoever. This is enforced by the package boundary.
- **Clear ownership.** Each package should have a single, well-defined purpose. Contributors should be able to understand a package's scope by reading its name.

## Decision

**Each AI concept is encapsulated as its own package.** We adopt a package-per-feature model rather than a monolithic package or a handful of coarse-grained packages.

Specifically:

1. `@cognikit/core` contains framework-agnostic primitives: protocol types, the streaming pipeline (SSE parsing, chunk decoding, provider adapters, retry, middleware, request dedup), and XState-based lifecycle state machines. It has no internal workspace dependencies and exactly one external runtime dependency (`xstate`).
2. Feature packages depend directly on `@cognikit/core` — there is no mandatory intermediate layer. Each represents a single, focused capability: `@cognikit/tools` (tool/function-calling primitives), `@cognikit/agents` (agent orchestration, also depending on `tools` and `streaming`), `@cognikit/streaming` (standalone streaming utilities), `@cognikit/analytics` (usage telemetry), `@cognikit/observability` (OpenTelemetry integration), and `@cognikit/utils` (general-purpose helpers).
3. `@cognikit/react` is a **separate binding** that provides React hooks wrapping `@cognikit/core`. It does not contain provider-specific or protocol-level logic — that stays in core.
4. UI-bound feature packages depend on `@cognikit/react` (and, where they also need core types directly, on `@cognikit/core` too): `@cognikit/chat`, `@cognikit/voice`, `@cognikit/devtools`, `@cognikit/markdown`, `@cognikit/citations`. `@cognikit/artifacts` depends on `@cognikit/react` and `@cognikit/markdown`.
5. `@cognikit/shared` holds internal-only utilities shared across packages in this workspace; it is marked `private` and never published.
6. Example applications live in `examples/` and are not published.

### Package Map

| Package | Directory | Description | Framework-Agnostic | Dependencies |
|---|---|---|---|---|
| `@cognikit/core` | `packages/core` | Protocol types, streaming pipeline, state machines | Yes | None (only external dep: `xstate`) |
| `@cognikit/react` | `packages/react` | React hooks and bindings | No (React-specific) | `@cognikit/core`; peer `react` |
| `@cognikit/tools` | `packages/tools` | Tool/function-calling primitives | Yes | `@cognikit/core` |
| `@cognikit/streaming` | `packages/streaming` | Standalone streaming utilities | Yes | — |
| `@cognikit/agents` | `packages/agents` | Agent orchestration | Yes | `@cognikit/core`, `@cognikit/tools`, `@cognikit/streaming` |
| `@cognikit/chat` | `packages/chat` | Chat UI components and hooks | No | `@cognikit/core`, `@cognikit/react`; peer `react` |
| `@cognikit/voice` | `packages/voice` | Voice input/output components | No | `@cognikit/core`, `@cognikit/react`; peer `react` |
| `@cognikit/devtools` | `packages/devtools` | Developer tooling (inspector, logger) | No | `@cognikit/core`, `@cognikit/react`; peer `react` |
| `@cognikit/markdown` | `packages/markdown` | Markdown rendering components | No | `@cognikit/react`; peer `react` |
| `@cognikit/citations` | `packages/citations` | Citation/source tracking components | No | `@cognikit/react`; peer `react` |
| `@cognikit/artifacts` | `packages/artifacts` | Artifact rendering and management | No | `@cognikit/react`, `@cognikit/markdown`; peer `react` |
| `@cognikit/analytics` | `packages/analytics` | Usage analytics and telemetry | Yes | `@cognikit/core` |
| `@cognikit/observability` | `packages/observability` | Tracing, metrics, OpenTelemetry | Yes | `@cognikit/core` |
| `@cognikit/utils` | `packages/utils` | General-purpose utility functions | Yes | — |
| `@cognikit/shared` | `packages/shared` | Internal-only shared utilities (`private`, never published) | Yes | — |

As of this revision, only `@cognikit/core` is implemented; every other package above is scaffolded (a `VERSION` placeholder export) pending its `ROADMAP.md` phase.

### Dependency Graph (Direct Dependencies Only)

```
                              @cognikit/core
                 (protocol types, streaming, state machines)
        ┌──────────┬───────────┬────────────┬──────────────┬───────────┐
        │          │           │            │              │           │
        ▼          ▼           ▼            ▼              ▼           ▼
   @cognikit/  @cognikit/  @cognikit/  @cognikit/    @cognikit/   @cognikit/
     react       tools     analytics  observability    (peers:      (leaf,
        │          │                                   streaming,   no deps)
        │          ▼                                    utils)
        │     @cognikit/agents ◄───── @cognikit/streaming
        │
  ┌─────┼────────┬──────────┬─────────────┐
  ▼     ▼        ▼          ▼             ▼
 chat  voice  devtools   markdown     citations
                              │
                              ▼
                         @cognikit/artifacts
```

Notes on the graph: `react`, `tools`, `analytics`, and `observability` are the only packages that depend directly on `core`. `agents` additionally depends on `tools` and `streaming`. Every React-bound package (`chat`, `voice`, `devtools`, `markdown`, `citations`) depends on `react`; `chat`, `voice`, and `devtools` also depend on `core` directly for its types. `artifacts` depends on both `react` and `markdown`. `streaming`, `utils`, and `shared` currently declare no internal dependencies.

## Rationale

### Independent Versioning

Each package can follow its own semantic versioning journey. The `@cognikit/core` package, being the foundation, will likely reach stability (1.0) before the feature packages. The React bindings may iterate more rapidly than the core. With independent versioning, a breaking change in `@cognikit/react` (e.g., dropping support for React 18) does not force an unnecessary major bump on `@cognikit/core`.

This is enabled by Changesets (see ADR 0004) with independent versioning mode, where each package's changelog and version are managed separately.

### Tree-Shaking at the Package Level

Modern bundlers (esbuild, Vite, Turbopack, Webpack 5) perform dead-code elimination at the module level. However, they cannot eliminate entire packages. By separating each feature into its own package, a consumer who only needs `@cognikit/tools` never downloads, parses, or bundles `@cognikit/agents` or `@cognikit/voice`. The dependency declaration in `package.json` is the ultimate tree-shaking mechanism — if it's not listed, it's not in the bundle.

### Framework-Agnosticism Enforced by the Boundary

`@cognikit/core` and the non-UI feature packages (`tools`, `agents`, `streaming`, `analytics`, `observability`, `utils`) have zero framework dependencies. They import from no React, Vue, Svelte, or Solid package. This is not a convention we hope developers will follow — it is enforced by the package boundary. If one of them accidentally imported from `react`, the pnpm strict resolution would fail the build because `react` is not declared in its `package.json`.

This boundary gives us confidence that we can add Vue, Svelte, Solid, or any future framework binding without refactoring the core logic. The core packages are framework-agnostic *by construction*, not by convention.

### Clear Ownership

Each package has a single README, a single set of tests, and a single purpose. A contributor working on chat functionality knows exactly which directory to enter: `packages/chat`. There is no ambiguity about where a new feature belongs, and no risk of unrelated concerns bleeding into a shared package.

## Consequences

### Positive

- **Focused packages.** Each package is small, testable, and understandable in isolation.
- **Independent evolution.** Breaking changes are scoped to the package where they occur.
- **Efficient tree-shaking.** Bundle size is minimized by architectural design, not by trusting the bundler's dead-code elimination alone.
- **Framework safety.** Framework-agnostic packages are guaranteed to remain framework-agnostic.
- **Parallel development.** Multiple contributors can work on different packages simultaneously with low merge conflict risk.

### Negative

- **More packages to manage.** Fourteen feature/framework packages plus `core` means fourteen-plus `package.json` files, `tsconfig.json` files, changelogs, and test suites. This overhead is mitigated by Turborepo (ADR 0001) and consistent tooling configuration at the root.
- **Cross-package refactoring overhead.** When an API change ripples across packages (e.g., a type in `@cognikit/core` changes, affecting `@cognikit/react`, `@cognikit/chat`, and everything downstream of `react`), the developer must make changes in multiple places. This is mitigated by TypeScript's project references and "go to definition" across workspace packages, which work seamlessly with pnpm workspaces.
- **Onboarding complexity.** New contributors see a large directory tree and may be overwhelmed. Clear documentation (READMEs per package, this ADR, and the architecture overview) mitigates this.
- **Publishing overhead.** Each package must be published independently to npm. Changesets automates the version-bumping and changelog generation (ADR 0004), leaving only the `npm publish` step manual, but the initial setup is more involved than a single-package publish.

## Alternatives Considered

### Monolithic Single Package (e.g., `cognikit`)

**Pros:** One `package.json`, one publish, one changelog. Simplest possible distribution model.

**Cons:** Consumers download all code regardless of what they use. Framework-agnosticism is a convention, not an enforcement — easy to accidentally import React in core. All features share the same version number, so a breaking change in the React bindings forces a major bump on the entire library. Tree-shaking relies entirely on the bundler, which cannot eliminate framework-specific code if the consumer imports from the same package.

**Why rejected:** This contradicts our architectural goals of framework-agnosticism and tree-shakeability.

### Coarse-Grained Packages (e.g., `@cognikit/core`, `@cognikit/react`, `@cognikit/vue`)

**Pros:** Fewer packages than the full per-feature split. Easier to manage at small scale.

**Cons:** The `@cognikit/core` package would grow to contain all feature logic (chat, completion, thread, etc.), becoming a kitchen-sink package. Versioning becomes coarser: a breaking change in chat forces a core bump. Tree-shaking within the package relies on the bundler's dead-code elimination, which is less reliable than package-level separation.

**Why rejected:** This is a reasonable middle ground but does not scale as well as the per-feature model. We prefer to start with fine-grained packages and potentially coalesce later if the overhead proves unmanageable, rather than starting coarse and having to split packages (a breaking change).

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
