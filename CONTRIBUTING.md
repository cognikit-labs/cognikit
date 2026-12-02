# Contributing to CogniKit

Thanks for helping out! CogniKit is the frontend half of AI chat for apps that bring their own backend. Whether you fix a typo, improve the docs or build a feature, this guide gets you from clone to merged PR.

**New to the code?** Read the [Codebase Guide](./docs/codebase-guide.md) first: it maps every file, gives a reading order and traces a request end to end.

Please also read our [Code of Conduct](./CODE_OF_CONDUCT.md).

---

## Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | 20+ | `node --version` |
| pnpm | 9+ | `pnpm --version` |
| Git | 2.30+ | `git --version` |

CogniKit uses pnpm workspaces; npm and Yarn won't work. To get the pnpm version declared in `package.json`:

```bash
corepack enable
corepack prepare pnpm@9 --activate
```

Recommended editor setup: VS Code with the Biome (`biomejs.biome`) and Vitest (`vitest.explorer`) extensions.

---

## Setup

```bash
# Fork on GitHub, then:
git clone https://github.com/YOUR_USERNAME/cognikit.git
cd cognikit
git remote add upstream https://github.com/cognikit-labs/cognikit.git

pnpm install   # also installs the Git hooks
pnpm build
pnpm test
```

Before starting new work, sync your fork:

```bash
git checkout main
git pull upstream main
git push origin main
```

---

## Useful Commands

| Command | Description |
|---|---|
| `pnpm build` | Build all packages (`tsc -b`) |
| `pnpm dev` | Watch mode across packages |
| `pnpm test` | Run all tests |
| `pnpm --filter @cognikit/core test` | Run one package's tests |
| `pnpm --filter @cognikit/core test:watch` | Watch mode for one package |
| `cd packages/core && npx vitest run protocol` | Run test files matching a name |
| `cd packages/core && npx vitest run --coverage` | Coverage report |
| `pnpm typecheck` | Type-check all packages |
| `pnpm lint` | Lint with Biome |
| `pnpm format` | Format all files with Biome |
| `pnpm check` | Lint + format check of the whole repo |
| `pnpm playground:dev` | Start the playground and the reference backend |
| `pnpm --filter reference-backend test` | End-to-end tests over real HTTP |
| `pnpm changeset` | Record a change for the next release |
| `pnpm clean` | Remove build output and `node_modules` |

---

## Making a Change

### 1. Find or open an issue

Check [existing issues](https://github.com/cognikit-labs/cognikit/issues) first; for anything beyond a small fix, open one so a maintainer can comment before you write code. Comment on an issue before starting so nobody duplicates the work. Good starting points are labeled `good first issue` and `help wanted`.

### 2. Create a branch

Name it `<type>/<short-description>`, lowercase with hyphens, e.g. `fix/sse-crlf-split`, `feat/use-chat-stop`, `docs/protocol-examples`. Add the issue number if there is one: `fix/issue-42-stream-parsing`.

### 3. Write code and tests

- Follow the [API Guidelines](./API_GUIDELINES.md) and [Design Principles](./DESIGN_PRINCIPLES.md), and the conventions in [AGENTS.md](./AGENTS.md#conventions) (`.js` import extensions, named exports only, short comments that say what and why).
- Changes to the request or response format must update [docs/protocol.md](./docs/protocol.md) — it's the contract backends rely on.
- Add tests next to the code in `src/__tests__/`. For a bug fix, add a test that fails without the fix. New code should be well covered (core is at ~95%).
- Make sure `pnpm typecheck`, `pnpm check` and `pnpm test` pass.

### 4. Add a changeset

Every change to a published package needs one:

```bash
pnpm changeset
```

Pick the affected packages, the bump type, and write a summary for users — it goes into the changelog. Include a `### Breaking Changes` section if anything breaks. While packages are `0.x`, use `minor` for breaking changes and new features and `patch` for fixes.

Skip the changeset for repo-level docs, CI changes, and changes to `apps/`.

### 5. Commit

Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `<type>(<scope>): <description>`.

| Type | Use for |
|---|---|
| `feat` | A new feature |
| `fix` | A bug fix |
| `docs` | Documentation only |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `perf` | Performance improvement |
| `test` | Adding or fixing tests |
| `chore` | Tooling, dependencies |
| `ci` | CI configuration |
| `style` | Formatting only |

Scope is the package (`core`, `react`) or `repo` for repo-wide changes. Add `!` for breaking changes: `feat(core)!: …`.

```
fix(core): split SSE lines that end in a bare CR
feat(react): add stop() to useChat
docs(repo): add FastAPI example to the protocol spec
```

The Git hooks run automatically: Biome formats and lints staged files on commit, commitlint checks the message, and `pnpm test` runs before push.

### 6. Open a pull request

Push your branch and open a PR against `main`, filling in the template. CI runs lint, then typecheck, tests, build, a changeset check and core's bundle-size limit. All must pass before review.

A maintainer reviews the PR; address feedback with new commits. Once approved, it's squash-merged and the changeset ships with the next release.

---

## Adding a New Package

Packages exist only when they have real code ([ADR 0008](./docs/adr/0008-bring-your-own-backend.md)) — open an issue first. Then mirror `packages/core`:

- `package.json` with `"type": "module"`, an `exports` map pointing at `dist/`, scripts `build: "pnpm clean && tsc -b tsconfig.build.json"`, `typecheck: "tsc --noEmit"`, `test: "vitest run"`, `lint: "biome check src"`, and `"files": ["dist", "README.md", "LICENSE"]` with `"prepack": "cp ../../LICENSE ./LICENSE"` (npm silently omits a missing `LICENSE` otherwise).
- Two TypeScript configs, as in `packages/core`: `tsconfig.json` (extends `../../tsconfig.base.json`, `noEmit`, includes `src` **with** tests — used by the editor and `pnpm typecheck`) and `tsconfig.build.json` (extends it, excludes `src/__tests__`, emits to `dist/` — used by `pnpm build`). This way tests are type-checked in CI.

Framework bindings are not separate packages: add them as a subpath of `@cognikit/core` (like `src/react/` → `@cognikit/core/react`), with the framework as an optional peer dependency.
- `vitest.config.ts`, `src/index.ts`, `src/__tests__/`, and a `README.md`.
- Framework packages list the framework as a `peerDependency`; workspace dependencies use `workspace:*`.

`pnpm-workspace.yaml` and `vitest.workspace.ts` pick up `packages/*` automatically.

---

## Troubleshooting

**`pnpm install` fails.** Check Node 20+ and pnpm 9+, enable Corepack (above), then `pnpm store prune && rm -rf node_modules && pnpm install`.

**TypeScript errors unrelated to your change.** Rebuild everything: `pnpm turbo build --force`.

**Tests pass in CI but fail locally (or the reverse).** `pnpm clean && pnpm install && pnpm test`, and compare Node and pnpm versions.

**Merge conflicts.** Sync `main`, then `git rebase main` on your branch. For `pnpm-lock.yaml`, take `main`'s version and regenerate: `git checkout main -- pnpm-lock.yaml && pnpm install`. Push with `git push --force-with-lease`.

---

## Getting Help

- [GitHub Discussions](https://github.com/cognikit-labs/cognikit/discussions) for questions
- [Issues](https://github.com/cognikit-labs/cognikit/issues) for bugs and feature requests

When asking, include what you're trying to do, what you tried, a minimal code example, and your Node/pnpm/OS versions.
