# ADR 0002: Use pnpm as Package Manager

- **Status:** Accepted
- **Date:** 2025-07-15
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

---

## Context

CogniKit is a multi-package monorepo. Every package depends on other packages within the workspace and on third-party dependencies from the npm registry. The choice of package manager has profound and lasting effects on:

- **Installation speed.** CI pipelines spend a significant fraction of their time restoring dependencies, and developers install dependencies frequently during onboarding, branch switching, and dependency updates.
- **Disk usage.** With tens or hundreds of packages, node_modules duplication becomes a real storage and I/O concern.
- **Dependency correctness.** Phantom dependencies — packages that are accessible at runtime despite not being declared in `package.json` — are a common source of "works on my machine" bugs, especially in monorepos where hoisting can mask missing declarations.
- **Workspace ergonomics.** The package manager must support linking local packages, running scripts across workspaces, and publishing packages independently.

We evaluated npm (with workspaces), Yarn v1 (Classic), Yarn v3+ (Berry, with Plug'n'Play), and pnpm.

## Decision

**We will use pnpm** as the package manager for CogniKit, specifically pnpm v9.x or later.

All developers and CI environments will use pnpm exclusively. The `packageManager` field in root `package.json` will pin the version, and `engines.pnpm` will enforce a minimum version constraint. Corepack will be enabled so that the correct pnpm version is used automatically.

```jsonc
// root package.json (excerpt)
{
  "packageManager": "pnpm@9.15.0",
  "engines": {
    "node": ">=18.0.0",
    "pnpm": ">=9.0.0"
  }
}
```

## Rationale

### Content-Addressable Storage

pnpm uses a global content-addressable store (`~/.pnpm-store` on most systems) where every package version is stored exactly once, keyed by a content hash. When a package appears in multiple projects or multiple workspaces within the same monorepo, it is hard-linked from the store rather than duplicated. This means:

- **Dramatically faster installs** on warm caches, since most packages are already in the store and only symlinks need to be created.
- **Dramatically lower disk usage.** A typical `node_modules` with npm or Yarn Classic can consume gigabytes for a modest monorepo; pnpm's approach reduces this by 50-70% in practice.
- **Deterministic and corruption-resistant.** Because every package is content-addressed, corrupted packages in one project do not affect others. A fresh install is always clean.

### Strict Dependency Resolution (No Phantom Dependencies)

pnpm creates a nested `node_modules` structure where each package can only access the dependencies it explicitly declares. This is in contrast to npm and Yarn Classic, which use a "flat" hoisting strategy where all dependencies are elevated to the root `node_modules`, making undeclared dependencies accidentally accessible.

For CogniKit, this strictness is particularly valuable:

- **Framework-agnostic core packages** must never accidentally depend on React, Vue, or any framework-specific code. pnpm's strict mode prevents accidental imports.
- **Internal workspace dependencies** are resolved via symlinks, and pnpm will fail the install if a package tries to import a workspace dependency it hasn't declared.
- **CI parity with local development.** The same strict resolution applies everywhere, eliminating "works in CI but not locally" (or vice versa) phantom dependency bugs.

### `workspace:*` Protocol

pnpm's `workspace:*` protocol allows packages to declare dependencies on other workspace packages with a wildcard version. During publishing (`pnpm publish`), the `workspace:*` is replaced with the actual version of the dependency. This means:

- Development always uses the latest local version of each workspace package (symlinked).
- Published packages declare exact version ranges, preventing breaking changes from bleeding across version boundaries.
- No need to manually bump internal dependency versions — the publish process handles it.

```jsonc
// packages/react/package.json (excerpt)
{
  "dependencies": {
    "@cognikit/core": "workspace:*",
    "@cognikit/runtime": "workspace:*"
  }
}
```

### Speed

pnpm's installs are consistently faster than npm and Yarn Classic across all scenarios (cold cache, warm cache, and partial installs). The combination of content-addressable storage, hard-linking, and a performant Rust-based resolver (in newer versions) makes pnpm the fastest package manager in the JavaScript ecosystem for monorepo workloads.

### Lockfile Stability

pnpm's lockfile (`pnpm-lock.yaml`) is designed to be human-readable and merge-friendly. In our experience, merge conflicts on `pnpm-lock.yaml` are rarer and easier to resolve than those on `package-lock.json` (npm) or `yarn.lock`. In a team environment where multiple contributors add or update dependencies concurrently, this reduces friction.

### Ecosystem Alignment

pnpm has become the de facto standard for modern JavaScript monorepos. The Turborepo starter (`create-turbo`) defaults to pnpm. Major projects including Next.js, Vite, Vue, and Prisma use pnpm for their own monorepos. Adopting pnpm aligns CogniKit with the direction of the ecosystem and ensures compatibility with tools and guides.

## Consequences

### Positive

- **Significant disk savings.** Developers and CI runners store one copy of each package version globally, not one per project or per workspace.
- **No phantom dependencies.** Every import is guaranteed to correspond to a declared dependency, catching missing `dependencies` or `devDependencies` at install time rather than at build time or runtime.
- **Fast CI pipelines.** Warm-cache `pnpm install` typically completes in seconds.
- **Workspace ergonomics.** `pnpm --filter @cognikit/react build` runs the build script only in the `react` package and its dependents. `pnpm add -D vitest --filter @cognikit/core` adds a dev dependency to a specific package.
- **Corepack compatibility.** Corepack, a Node.js built-in, ensures every developer and CI environment uses the exact same pnpm version without manual installation.

### Negative

- **Symlink complexity.** pnpm's nested `node_modules` structure can confuse tools that make assumptions about flat `node_modules` (e.g., some legacy bundlers or Electron applications). For CogniKit's toolchain (TypeScript, esbuild, Vitest, Turborepo), this is not an issue.
- **Learning curve.** Developers accustomed to npm or Yarn may need to learn pnpm-specific concepts (e.g., `pnpm why`, `pnpm patch`, filters, `--shamefully-hoist`). The learning curve is shallow and one-time.
- **Occasional ecosystem friction.** A very small number of npm packages (typically older or poorly maintained ones) make assumptions about flat `node_modules` and break under pnpm. pnpm's `shamefully-hoist=true` or `public-hoist-pattern[]` options can resolve these, but they are a configuration escape hatch, not a first-class pattern.

## Alternatives Considered

### npm Workspaces

**Pros:** Bundled with Node.js. Zero additional installation. Familiar to every JavaScript developer.

**Cons:** npm's hoisting algorithm is less efficient than pnpm's content-addressable store, resulting in slower installs and higher disk usage. Phantom dependencies are allowed, which undermines the strictness we want for our framework-agnostic packages. npm workspaces lack a `workspace:*` equivalent, requiring manual version bumping of internal dependencies. The `package-lock.json` format (`lockfileVersion: 3`) is verbose and prone to merge conflicts.

**Why rejected:** While npm has improved significantly, pnpm's strictness and performance advantages are too compelling for a monorepo of our design.

### Yarn v1 (Classic)

**Pros:** Mature, stable, and battle-tested in large monorepos. Familiar to many developers.

**Cons:** Yarn Classic is in maintenance mode. All active development is on Yarn Berry (v3+). Yarn Classic does not prevent phantom dependencies. Its hoisting strategy is similar to npm's. It lacks the content-addressable storage model that gives pnpm its disk and speed advantages.

**Why rejected:** Adopting a legacy, maintenance-mode tool for a greenfield project is not forward-looking.

### Yarn Berry (v3+) with Plug'n'Play

**Pros:** Plug'n'Play (PnP) eliminates `node_modules` entirely, replacing it with a `.pnp.cjs` resolution file. This is the fastest possible resolution strategy and completely eliminates phantom dependencies. Yarn Berry also offers `workspace:*` protocol and excellent workspaces support.

**Cons:** PnP is not a drop-in replacement for `node_modules`. Many tools in the JavaScript ecosystem (IDEs, TypeScript language servers, certain bundlers and test runners) do not support PnP natively and require compatibility plugins or workarounds (`yarn pnpify`, `@yarnpkg/sdks`). This creates ongoing friction and an unpredictable developer experience. Yarn Berry also has a smaller community and fewer learning resources compared to pnpm.

**Why rejected:** While PnP is technically superior, the ecosystem gaps introduce unacceptable friction for contributors. We value a setup that works out of the box with VS Code, Vitest, esbuild, and Playwright without additional configuration. Yarn Berry's `nodeLinker: node_modules` mode addresses this but eliminates PnP's primary advantage, at which point pnpm is the more mature and battle-tested choice.

---

## References

- [pnpm Documentation](https://pnpm.io)
- [pnpm Workspace Protocol](https://pnpm.io/workspaces)
- [pnpm vs npm vs Yarn (Benchmarks)](https://pnpm.io/benchmarks)
- [Yarn Berry Documentation](https://yarnpkg.com)
- [Corepack](https://nodejs.org/api/corepack.html)
