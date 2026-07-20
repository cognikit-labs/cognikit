# ADR 0003: Package Boundaries and Dependency Topology

- **Status:** Accepted
- **Date:** 2025-07-16
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

---

## Context

CogniKit provides primitives for building AI-powered user interfaces. The library spans multiple dimensions: a framework-agnostic core, reactive state management, framework-specific bindings (React, eventually Vue and Svelte), developer tools, and observability. Packaging these concerns correctly is critical to:

- **Tree-shakeability.** Consumers must not pay the bundle-size cost for code they don't use. If the React bindings are in the same package as Vue bindings, every React consumer downloads Vue code.
- **Versioning independence.** A breaking change in the React bindings must not force a major version bump of the core, and vice versa. Package-level versioning allows each surface area to evolve at its own pace.
- **Framework agnosticism.** The core logic (state machines, streaming parsers, protocol handlers) must be usable without any framework dependency whatsoever. This is enforced by the package boundary.
- **Clear ownership.** Each package should have a single, well-defined purpose. Contributors should be able to understand a package's scope by reading its name.

## Decision

**Each AI concept is encapsulated as its own package.** We will adopt a package-per-feature model rather than a monolithic package or a handful of coarse-grained packages.

Specifically:

1. `@cognikit/core` contains framework-agnostic primitives: observable state, streaming protocol handlers, type definitions, and the lowest-level building blocks.
2. `@cognikit/runtime` builds on core to provide reactive runtime logic: stream consumption, state synchronization, error handling, and lifecycle management.
3. Feature packages (`@cognikit/chat`, `@cognikit/completion`, `@cognikit/thread`) each represent a single AI interaction pattern. They depend on `@cognikit/runtime` and are framework-agnostic.
4. `@cognikit/react` is a **separate binding** that provides React hooks and (optionally) headless components wrapping the feature packages. It does not contain any AI logic — it delegates entirely to the core/runtime/feature packages.
5. `@cognikit/devtools` and `@cognikit/observability` are auxiliary packages for developer experience and production monitoring.
6. Example applications live in `examples/` and are not published.

### Package Map

| Package | Directory | Description | Framework-Agnostic | Dependencies |
|---|---|---|---|---|
| `@cognikit/core` | `packages/core` | Observable primitives, types, streaming protocol | Yes | None (zero external deps) |
| `@cognikit/runtime` | `packages/runtime` | Reactive runtime, stream state machines | Yes | `@cognikit/core` |
| `@cognikit/chat` | `packages/chat` | Chat conversation primitives | Yes | `@cognikit/runtime` |
| `@cognikit/completion` | `packages/completion` | Text completion primitives | Yes | `@cognikit/runtime` |
| `@cognikit/thread` | `packages/thread` | Message threading and history | Yes | `@cognikit/runtime` |
| `@cognikit/react` | `packages/react` | React hooks and headless components | No (React-specific) | `@cognikit/chat`, `@cognikit/completion`, `@cognikit/thread` |
| `@cognikit/devtools` | `packages/devtools` | Developer tooling (inspector, logger) | Yes | `@cognikit/core` |
| `@cognikit/observability` | `packages/observability` | Tracing, metrics, OpenTelemetry | Yes | `@cognikit/core` |

### Dependency Graph (Direct Dependencies Only)

```
                        ┌─────────────────┐
                        │   @cognikit/core  │
                        └────────┬────────┘
                                 │
              ┌──────────────────┼──────────────────┐
              │                  │                  │
              ▼                  ▼                  ▼
    ┌─────────────────┐  ┌──────────────┐  ┌───────────────────┐
    │ @cognikit/runtime │  │@cognikit/      │  │ @cognikit/          │
    └────────┬────────┘  │  devtools    │  │   observability   │
             │            └──────────────┘  └───────────────────┘
    ┌────────┼────────┐
    │        │        │
    ▼        ▼        ▼
┌──────┐ ┌────────┐ ┌────────┐
│ chat │ │complet.│ │ thread │
└──┬───┘ └───┬────┘ └───┬────┘
   │         │          │
   └─────────┼──────────┘
             │
             ▼
   ┌──────────────────┐
   │  @cognikit/react   │
   └──────────────────┘
```

## Rationale

### Independent Versioning

Each package can follow its own semantic versioning journey. The `@cognikit/core` package, being the foundation, will likely reach stability (1.0) before the feature packages. The React bindings may iterate more rapidly than the core. With independent versioning, a breaking change in `@cognikit/react` (e.g., dropping support for React 18) does not force an unnecessary major bump on `@cognikit/core`.

This is enabled by Changesets (see ADR 0004) with independent versioning mode, where each package's changelog and version are managed separately.

### Tree-Shaking at the Package Level

Modern bundlers (esbuild, Vite, Turbopack, Webpack 5) perform dead-code elimination at the module level. However, they cannot eliminate entire packages. By separating each feature into its own package, a consumer who only needs `@cognikit/chat` never downloads, parses, or bundles `@cognikit/completion` or `@cognikit/thread`. The dependency declaration in `package.json` is the ultimate tree-shaking mechanism — if it's not listed, it's not in the bundle.

### Framework-Agnosticism Enforced by the Boundary

The core, runtime, and feature packages have zero framework dependencies. They import from no React, Vue, Svelte, or Solid package. This is not a convention we hope developers will follow — it is enforced by the package boundary. If `@cognikit/chat` accidentally imports from `react`, the pnpm strict resolution will fail the build because `react` is not declared in its `package.json`.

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

- **More packages to manage.** Eight packages (and growing) means eight `package.json` files, eight `tsconfig.json` files, eight changelogs, and eight sets of tests. This overhead is mitigated by Turborepo (ADR 0001) and consistent tooling configuration at the root.
- **Cross-package refactoring overhead.** When an API change ripples across packages (e.g., a type in `@cognikit/core` changes, affecting `@cognikit/runtime`, `@cognikit/chat`, and `@cognikit/react`), the developer must make changes in multiple places. This is mitigated by TypeScript's project references and "go to definition" across workspace packages, which work seamlessly with pnpm workspaces.
- **Onboarding complexity.** New contributors see a large directory tree and may be overwhelmed. Clear documentation (READMEs per package, this ADR, and the architecture overview) mitigates this.
- **Publishing overhead.** Each package must be published independently to npm. Changesets automates this (ADR 0004), but the initial setup is more involved than a single-package publish.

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
