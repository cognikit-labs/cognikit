# ADR 0007: Monorepo Folder Structure

- **Status:** Accepted (amended 2026-07-23 — see note below)
- **Date:** 2025-07-17
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

> **2026-07-23 amendment:** the original version of this ADR specified a parallel `tests/` directory mirroring `src/`, and rejected co-locating tests inside `src/`. What was actually built — consistently, across all 17 packages — is tests co-located in `src/__tests__/`. This revision documents the convention actually in use and moves the `tests/`-mirror approach to Alternatives Considered. It also corrects references to a root `vitest.workspace.ts` file, which does not exist; each package configures Vitest independently.
>
> **2026-07-24 amendment:** the `examples/` directory described below was removed. It never grew past four README-only stubs (`nextjs-chat`, `streaming-demo`, `tool-calling`, `voice-agent`) — no `package.json`, no source, and (contrary to this ADR's original Consequences section) it was never actually wired into CI. The "three-directory root" decision is revised to a **two-directory root** (`apps/`, `packages/`). Any future standalone example application will live under `apps/` instead — accepting the trade-off that `apps/` members are pnpm workspace packages consuming `@cognikit/*` via `workspace:*`, not standalone installs of the published npm package the way the original `examples/` design intended. Since nothing was ever built under the old design, this is a simplification, not a reversal of working infrastructure.

---

## Context

CogniKit is a multi-package monorepo with packages, example applications, tooling configuration, and documentation. The folder structure must be:

1. **Predictable.** A new contributor should be able to find any file without asking. The location of a package's source code, tests, and configuration must follow a consistent pattern.
2. **Scalable.** Adding new packages, framework bindings, or example applications must not require restructuring. The directory tree should grow organically without collisions.
3. **Tool-friendly.** Tools that operate at the monorepo level (Turborepo, pnpm, ESLint, TypeScript, Vitest) must work without per-tool path configuration.
4. **Industry-aligned.** The structure should feel familiar to anyone who has worked with a Turborepo, Nx, or pnpm workspace monorepo. We should not invent a novel layout.

## Decision

We adopt a **two-directory root** structure (originally three — see the 2026-07-24 amendment above):

```
cognikit/
├── apps/               # Application packages (not published to npm) —
│                       # includes standalone example/demo apps
├── packages/           # Library packages (published to npm)
├── docs/               # Documentation (ADRs, architecture, guides)
├── tooling/            # Shared tooling configuration
├── turbo.json          # Turborepo pipeline
├── pnpm-workspace.yaml # pnpm workspace definition
├── package.json        # Root package.json (scripts, devDependencies)
├── tsconfig.base.json  # Shared TypeScript configuration
├── eslint.config.mjs   # Shared ESLint configuration
└── vitest.workspace.ts # Vitest workspace configuration
```

### `apps/` — Application Packages

Applications that are part of the monorepo but not published to npm. These may include:

- `apps/docs/` — The documentation website (built with VitePress, Next.js, or Astro, Starlight, etc.)
- `apps/playground/` — An interactive playground for testing CogniKit features in a browser

Applications are in `apps/` rather than `packages/` because they are never published and are not consumed as dependencies by any other package. The distinction makes it immediately clear which directories contain distributable code.

### `packages/` — Library Packages

Every CogniKit library package lives here, one directory per package:

```
packages/
├── core/              # @cognikit/core
├── react/             # @cognikit/react
├── agents/            # @cognikit/agents
├── devtools/          # @cognikit/devtools
├── utils/             # @cognikit/utils (internal-only)
└── shared/            # @cognikit/shared (internal-only, private)
```

CogniKit is organized around a small number of flagship packages rather than one package per feature — see [ADR 0003](./0003-package-boundaries.md) for the full rationale. `create-cognikit`, the fifth flagship package, is a CLI and does not live under `packages/`.

Each package follows a **uniform internal structure**:

```
packages/react/
├── src/                    # Source code
│   ├── index.ts            # Barrel export (public API surface)
│   ├── use-chat.ts         # useChat hook implementation
│   ├── types.ts            # Public type definitions
│   ├── utils.ts            # Internal utilities
│   └── __tests__/          # Tests, co-located with the source they cover
│       ├── use-chat.test.ts
│       └── types.test.ts
├── package.json            # Package manifest
├── tsconfig.json           # Package TypeScript config (extends root, or
│                           # @cognikit/tsconfig for React-touching packages)
├── README.md               # Package-level documentation
├── CHANGELOG.md            # Auto-generated by Changesets
└── .gitignore              # Package-specific ignores
```

#### Key Conventions

**`src/index.ts` — The Barrel Export**

Every package has a single entry point: `src/index.ts`. This file re-exports the public API and nothing else:

```typescript
// packages/react/src/index.ts
export { useChat } from './use-chat';
export type { UseChatOptions, UseChatReturn, ChatMessage } from './types';

// Deliberately NOT exported: internal utilities, state machine, protocol handlers
```

Only symbols exported from `index.ts` are part of the public API and subject to semver guarantees. Everything else is an implementation detail.

**`__internal__/` — Private Modules**

The `__internal__/` directory (note the double underscores, matching Python's convention) contains modules that are deliberately **not exported** from `index.ts`. The naming convention serves as a visual warning: "You should not import from here; these APIs are unstable and may change without notice."

TypeScript's `compilerOptions.paths` and ESLint's `import/no-internal-modules` rule can enforce this at build time, preventing accidental imports of internal modules from other packages.

**`src/__tests__/` — Co-Located With Source**

Tests live inside `src/__tests__/`, next to the code they cover, rather than in a parallel top-level `tests/` directory. This makes a test easy to find from its source file (and vice versa) without mentally mapping between two parallel trees, and each package's `tsconfig.json` simply excludes `src/__tests__` from the build (`"exclude": ["src/__tests__", "dist", "node_modules"]`) so test-only code never ships in `dist/`.

### `examples/` — Removed (2026-07-24)

This ADR originally specified a standalone, non-workspace `examples/` directory here. It was removed after never growing past four README-only stubs — see the amendment note at the top of this document. Any future example/demo application lives under `apps/` as a regular workspace member instead.

### `docs/` — Documentation

```
docs/
├── adr/                     # Architecture Decision Records
│   ├── 0001-use-turborepo.md
│   ├── 0002-use-pnpm.md
│   └── ...
├── architecture/            # Architecture documentation
│   └── overview.md
├── contributing/            # Contribution guides
│   └── first-contribution.md
└── guides/                  # Usage guides and tutorials
    ├── getting-started.md
    ├── streaming.md
    └── tool-calling.md
```

### `tooling/` — Shared Tooling Configuration

Configuration that is shared across packages but not part of the build pipeline itself:

```
tooling/
├── eslint/              # Shared ESLint configurations
├── prettier/            # Shared Prettier configuration
├── typescript/          # Shared tsconfig files
└── vitest/              # Shared Vitest configuration
```

## Rationale

### Predictable

The two-directory root (`apps/`, `packages/`) gives every contributor an immediate answer to "where does this live?":

- Is it a library to be published? → `packages/`
- Is it an application, or a demo/example app, that consumes the libraries? → `apps/`

The uniform internal structure (every package has `src/index.ts`, `tests/`, `__internal__/`) means that once a contributor understands one package, they understand all of them.

### Scalable

Adding a new package is mechanical:

1. Create `packages/new-package/` with the standard structure.
2. Add `package.json` with `"name": "@cognikit/new-package"`.
3. Add the workspace dependency to `pnpm-workspace.yaml` (already covered by `packages/*`).
4. Begin development.

No restructuring is needed because the `packages/*` glob in `pnpm-workspace.yaml` automatically picks up new directories.

Adding a new framework binding (e.g., `@cognikit/vue`) is equally mechanical: create `packages/vue/`, depend on the existing feature packages, write Vue composables, and publish.

### Tool-Friendly

Every tool in our stack works with this structure out of the box:

- **pnpm workspaces:** `pnpm-workspace.yaml` defines `packages: ['packages/*', 'apps/*']`.
- **Turborepo:** `turbo.json` uses `dependsOn: ["^build"]`, which resolves dependencies via `package.json` files in workspace packages.
- **TypeScript:** `tsconfig.base.json` at the root is extended by each package's `tsconfig.json`. Project references are configured per-package for fast incremental builds.
- **ESLint:** Flat config (`eslint.config.mjs`) at the root with per-package overrides where necessary.
- **Vitest:** each package configures its own `vitest.config.ts` and runs independently via its `test` script; Turborepo's `test`/`test:coverage` tasks fan that out across the workspace.

### Industry Alignment

This structure is directly modeled on:

- **Turborepo starter (`create-turbo`):** Uses `apps/` and `packages/` by default.
- **TanStack:** Uses `packages/` for all libraries.
- **shadcn/ui:** Uses `packages/` for CLI and `apps/` for the documentation site.
- **Many Vercel examples:** Use the same `apps/` + `packages/` layout.

A contributor who has worked on any modern JavaScript monorepo will immediately recognize this structure.

## Consequences

### Positive

- **Intuitive layout.** No need to document "where things go" beyond the standard structure.
- **Easy onboarding.** One pattern, repeated across all packages.
- **Tooling integration.** pnpm, Turborepo, TypeScript, ESLint, and Vitest all work with minimal configuration.
- **Scales to 50+ packages.** The structure is flat (no nesting of packages within packages) and the glob-based workspace definition automatically includes new packages.

### Negative

- **Root directory can feel busy.** With `turbo.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.mjs`, `vitest.workspace.ts`, `package.json`, `.github/`, `.changeset/`, and the top-level directories, the root has many entries. This is unavoidable for any well-configured monorepo and is mitigated by the fact that most contributors work within a specific package, not at the root.
- **Nesting depth.** A file deep in the tree (`packages/react/src/__internal__/state-machine.ts`) has more path segments than in a flat project. Modern editors and terminals handle this well, and Turborepo's `--filter` makes sure you only operate on relevant packages.
- **`apps/`-based examples are workspace-linked, not real npm installs.** Since the original standalone `examples/` directory was removed (2026-07-24 amendment) in favor of demo apps living under `apps/`, any future example app will consume `@cognikit/*` via `workspace:*` like `apps/playground` does today — convenient for keeping examples in sync with source changes, but it can't catch a packaging bug (e.g. a bad `exports` map, a missing `files` entry) that would only surface for a real `npm install` consumer. If that class of bug matters enough to test for, it needs a separate, deliberately-standalone check — not something the current structure provides for free.

## Alternatives Considered

### Nested Packages (e.g., `packages/react/chat/`)

**Pros:** Groups framework bindings together. Could make it clearer which packages are React-specific.

**Cons:** Deep nesting complicates package discovery. The `packages/*/` glob in `pnpm-workspace.yaml` would need to become `packages/**/*`, which is less clear about intent. Paths become unwieldy (`packages/frameworks/react/chat/src/index.ts`). Most Turborepo projects use a flat `packages/` directory.

**Why rejected:** Flat `packages/` is simpler and more predictable. The `@cognikit/` scope prefix already provides namespace distinction, and the package name communicates the relationship (e.g., `@cognikit/react` vs `@cognikit/agents`).

### `src/` at Root Level (No `packages/`)

**Pros:** Fewer directories at the root. Feels like a traditional single-package project.

**Cons:** Does not scale to multiple packages. Turborepo and pnpm workspaces expect packages in a subdirectory. All tooling configuration would need per-package paths. Conflicts with the mental model of a monorepo.

**Why rejected:** This is not a monorepo structure. It works poorly with pnpm workspaces and Turborepo.

### Parallel `tests/` Directory Mirroring `src/`

**Pros:** Keeps `src/` limited to production code only. Makes it easy to apply test-specific TypeScript settings to the whole `tests/` tree without touching `src/`'s config.

**Cons:** Requires contributors to mentally map between two parallel trees to find a test for a given source file (or vice versa) as a package grows. Adds a second top-level directory to configure and exclude in tooling.

**Why rejected:** In practice, `src/__tests__/` proved simpler to navigate and required no more tooling configuration than the parallel-`tests/` approach — a single `exclude: ["src/__tests__"]` entry in each package's `tsconfig.json` keeps test code out of `dist/` just as effectively as a separate top-level directory would.

---

## References

- [Turborepo Starter (`create-turbo`)](https://turbo.build/repo/docs/getting-started/create-new)
- [pnpm Workspace Configuration](https://pnpm.io/workspaces)
- [TanStack Query Repository Structure](https://github.com/TanStack/query)
- [shadcn/ui Monorepo Structure](https://github.com/shadcn-ui/ui)
