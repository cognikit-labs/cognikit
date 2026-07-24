# ADR 0001: Use Turborepo for Monorepo Orchestration

- **Status:** Accepted
- **Date:** 2025-07-15
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

---

## Context

CogniKit is a monorepo composed of multiple packages — a framework-agnostic core, framework bindings (React, eventually Vue and Svelte), shared utilities, observability tooling, development tools, and example applications. Each package has its own build, test, and lint lifecycle. As the monorepo grows, the number of interlocking tasks increases combinatorially, and without a dedicated orchestrator, the developer experience and CI performance degrade rapidly.

We evaluated the following requirements for monorepo orchestration:

1. **Task dependency management.** When `@cognikit/core` changes, `@cognikit/react`, `@cognikit/agents`, `@cognikit/devtools`, and every consumer must rebuild in the correct order.
2. **Caching.** Identical inputs (source files, dependencies, environment) must produce identical cached outputs. CI pipelines must skip work that has already been performed.
3. **Parallelism.** Independent tasks (linting `core` while testing `react`) must execute concurrently without manual configuration.
4. **Incremental adoption.** We must be able to start simple and layer on complexity as the monorepo scales, rather than committing to an all-or-nothing configuration.
5. **Ecosystem alignment.** The tool should integrate cleanly with pnpm workspaces, TypeScript project references, and standard CI platforms (GitHub Actions, Vercel, etc.).
6. **Remote caching (future).** While not an immediate need, the ability to share cached task outputs across machines (team members, CI runners) is a strong forward-looking requirement.

## Decision

**We will use Turborepo** as the monorepo orchestration tool for CogniKit.

Turborepo is chosen over Nx, Lerna, Rush, Lage, and custom shell scripts. Specifically, we will use Turborepo v2.x, configured with a root `turbo.json`, integrated with pnpm workspaces, and wired into our GitHub Actions CI pipelines.

### Key Configuration Decisions

```jsonc
// turbo.json (conceptual)
{
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": ["tsconfig.base.json", ".env"],
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**", ".next/**"],
      "cache": true
    },
    "test": {
      "dependsOn": ["build"],
      "cache": true,
      "inputs": ["src/**", "tests/**", "vitest.config.ts"]
    },
    "lint": {
      "cache": true
    },
    "typecheck": {
      "dependsOn": ["^build"],
      "cache": true
    },
    "dev": {
      "cache": false,
      "persistent": true
    }
  }
}
```

The `^build` syntax ensures that a package's dependencies are built before the package itself — Turborepo resolves the topological order automatically.

## Rationale

### Zero-Configuration Topology

Turborepo infers the task graph directly from the `package.json` dependency declarations inside each workspace package. There is no separate project graph to maintain; the monorepo *is* the graph. This eliminates a whole class of drift problems where the task graph disagrees with the dependency graph.

### Rust-Performance Core

Turborepo v2 is implemented in Rust. File hashing, graph traversal, and task scheduling are all orders of magnitude faster than JavaScript-based alternatives. On a cold cache, the overhead Turborepo introduces is measured in tens of milliseconds; on a warm cache, the entire pipeline can complete in under a second.

### Content-Aware Caching

Turborepo computes a hash of all inputs to a task (source files, resolved dependencies, environment variables declared in `globalDependencies`) and stores the task outputs keyed by that hash. When the same hash is encountered again — whether on the same machine or via remote caching — the task is skipped and the outputs are restored from cache. This is particularly impactful in CI, where the majority of commits do not change every package.

### Remote Caching as a First-Class Feature

Turborepo offers Vercel Remote Cache (free for open-source projects) and supports custom remote cache backends via its API. While we do not activate remote caching immediately, the architecture supports it without rework. This future-proofs our CI pipeline against growing contributor velocity.

### Simple Pipeline Configuration

Compared to Nx's `project.json` per-package configuration, Turborepo's single `turbo.json` at the root is dramatically simpler to reason about. There is one place to understand what the pipeline looks like, and the conventions cascade to all packages uniformly.

### Vercel Backing and Community Momentum

Turborepo is maintained by Vercel, the company behind Next.js and the Vercel platform. The tool has strong ongoing investment, a large and active community, and is the default monorepo tool in the official Turborepo starter (`create-turbo`). This aligns with our goal of using well-supported, battle-tested infrastructure.

## Consequences

### Positive

- **Faster local development.** `turbo dev` starts all dev servers concurrently. `turbo build --force` rebuilds only what changed. Warm-cache builds complete near-instantly.
- **Cache hits in CI.** Our GitHub Actions workflows use Turborepo's caching to skip unchanged builds and tests, reducing CI minutes and shortening feedback loops.
- **Simple mental model.** New contributors run `pnpm build` (which delegates to `turbo build`) and everything just works in the right order. There is no need to learn a custom task runner.
- **Gradual complexity.** We start with basic `build`, `test`, `lint`, and `typecheck` tasks. As needs evolve (e.g., adding `e2e`, `size-limit`, `generate:docs`), we add task entries without restructuring.

### Negative

- **Vendor dependency.** We are tying our build infrastructure to a Vercel-maintained tool. While Turborepo is open-source (MPL 2.0), a change in stewardship or direction could create migration pressure. We mitigate this by keeping `turbo.json` minimal and avoiding deep integration with Turborepo-specific APIs beyond what is necessary.
- **Remote caching lock-in (future).** If we adopt Vercel Remote Cache, we become dependent on Vercel's infrastructure for optimal CI performance. We can mitigate this with a self-hosted remote cache backend if needed.
- **Learning curve for advanced features.** Features like `--filter`, `--parallel`, and `--cache-dir` require understanding to use effectively, but they are optional and not needed for day-to-day work.

## Alternatives Considered

### Nx

**Pros:** Extremely powerful project graph, generators, code generation, and plugin ecosystem. The `nx graph` visualization is best-in-class. Supports distributed task execution across multiple machines.

**Cons:** Requires per-package `project.json` files, which adds maintenance burden and cognitive overhead. The plugin system is powerful but encourages deep coupling to Nx abstractions. Configuration sprawl makes it harder for new contributors to understand the pipeline. Overkill for a monorepo of our current and projected scale.

**Why rejected:** Nx is a heavier commitment than we need. The complexity-to-value ratio is unfavorable for a monorepo that is primarily a collection of npm packages with straightforward build pipelines. We can always migrate to Nx later if our needs grow beyond Turborepo's capabilities, but the reverse migration would be far more costly.

### Lerna

**Pros:** Mature, widely adopted, and the original monorepo tool for the JavaScript ecosystem. Lerna v6+ integrates with Nx for task orchestration.

**Cons:** Lerna is in maintenance mode. The recommendation from the Lerna team and the broader community is to use Turborepo or Nx for new projects. Lerna's native task runner is slower and less capable than modern alternatives. Its caching story is weaker.

**Why rejected:** Lerna is legacy infrastructure. Adopting it for a greenfield project would be going against the grain of ecosystem evolution.

### Rush

**Pros:** Microsoft-maintained, extremely rigorous about dependency management, phantom dependency prevention, and reproducible builds. Excellent for very large monorepos (hundreds of packages, thousands of developers).

**Cons:** Heavy configuration with multiple config files (`rush.json`, `common-versions.json`, `pnpm-config.json`, etc.). Enforces a specific workflow that is opinionated about branch strategy, publishing, and versioning. Steep learning curve. Over-engineered for our scale.

**Why rejected:** Rush solves problems we don't have and imposes constraints we don't need. Its rigidity would slow iteration in a project that is still defining its boundaries.

### Custom Shell Scripts

**Pros:** Zero dependencies, full control, no learning curve for the tool itself.

**Cons:** Reimplementing dependency-graph-aware task execution, caching, and parallelism is non-trivial and error-prone. The scripts become a maintenance burden as the monorepo grows. CI integration requires bespoke logic. We would be building tooling instead of building CogniKit.

**Why rejected:** The engineering cost of building and maintaining a custom orchestrator far exceeds the cost of adopting Turborepo, for a fraction of the capability.

---

## References

- [Turborepo Documentation](https://turbo.build/repo/docs)
- [Turborepo v2 Announcement](https://turbo.build/blog/turbo-2-0)
- [Nx Documentation](https://nx.dev)
- [Lerna Documentation](https://lerna.js.org)
- [Rush Documentation](https://rushjs.io)
