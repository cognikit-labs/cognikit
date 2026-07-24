# Your First Contribution to CogniKit

Welcome! This guide will walk you through making your first contribution to CogniKit, from cloning the repository to getting your pull request merged.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Step 1: Fork and Clone](#step-1-fork-and-clone)
3. [Step 2: Install Dependencies](#step-2-install-dependencies)
4. [Step 3: Create a Branch](#step-3-create-a-branch)
5. [Step 4: Make Your Changes](#step-4-make-your-changes)
6. [Step 5: Run Tests and Checks](#step-5-run-tests-and-checks)
7. [Step 6: Add a Changeset](#step-6-add-a-changeset)
8. [Step 7: Commit Your Changes](#step-7-commit-your-changes)
9. [Step 8: Push and Open a Pull Request](#step-8-push-and-open-a-pull-request)
10. [Step 9: What Happens Next](#step-9-what-happens-next)
11. [Troubleshooting](#troubleshooting)
12. [Need Help?](#need-help)

---

## Prerequisites

Before you begin, make sure you have the following installed:

| Tool | Minimum Version | Check Command | Purpose |
|---|---|---|---|
| **Node.js** | 20.0.0 or later | `node --version` | JavaScript runtime |
| **pnpm** | 9.0.0 or later | `pnpm --version` | Package manager (see note below) |
| **Git** | 2.30 or later | `git --version` | Version control |
| **A GitHub account** | — | — | To fork, open PRs, and participate in code review |

> **Note on pnpm:** CogniKit uses pnpm workspaces. npm and Yarn will not work. If you don't have pnpm installed, run:
>
> ```bash
> corepack enable
> corepack prepare pnpm@9 --activate
> ```
>
> Corepack is bundled with Node.js 16.9+. It ensures everyone uses the same pnpm version declared in our `package.json`.

### Recommended (Optional)

- **VS Code** with the following extensions:
  - Biome (`biomejs.biome`) — formatting and most linting
  - ESLint (`dbaeumer.vscode-eslint`) — supplements Biome with a couple of promise-safety rules it doesn't cover
  - Vitest (`vitest.explorer`)
  - Error Lens (`usernamehw.errorlens`)
- **Zed** editor (pre-configured for this project; simply open the repository).

---

## Step 1: Fork and Clone

### 1.1 Fork the Repository

1. Go to the [CogniKit GitHub repository](https://github.com/cognikit-labs/cognikit) (replace with actual URL).
2. Click the **Fork** button in the top-right corner.
3. Choose your personal account as the destination.

### 1.2 Clone Your Fork

```bash
git clone https://github.com/YOUR_USERNAME/cognikit.git
cd cognikit
```

### 1.3 Add the Upstream Remote

Adding the upstream remote allows you to pull the latest changes from the main repository:

```bash
git remote add upstream https://github.com/cognikit-labs/cognikit.git
```

Verify the remotes are configured correctly:

```bash
git remote -v
# origin    https://github.com/YOUR_USERNAME/cognikit.git (fetch)
# origin    https://github.com/YOUR_USERNAME/cognikit.git (push)
# upstream  https://github.com/cognikit-labs/cognikit.git (fetch)
# upstream  https://github.com/cognikit-labs/cognikit.git (push)
```

### 1.4 Keep Your Fork in Sync

Before starting any new work, sync your fork with the upstream:

```bash
git checkout main
git pull upstream main
git push origin main
```

---

## Step 2: Install Dependencies

From the repository root, run:

```bash
pnpm install
```

This will:

- Install all dependencies for all packages using pnpm's content-addressable storage.
- Create symlinks between workspace packages (e.g., `packages/react/node_modules/@cognikit/core` → `packages/core`).
- Set up Git hooks via Husky (pre-commit linting, commit message validation).

> **What if pnpm install fails?** See the [Troubleshooting](#troubleshooting) section.

---

## Step 3: Create a Branch

Create a new branch from `main` for your work. Follow our branch naming conventions:

### Branch Naming Conventions

| Type | Pattern | Example |
|---|---|---|
| Bug fix | `fix/description` | `fix/use-chat-memory-leak` |
| New feature | `feat/description` | `feat/add-tool-call-support` |
| Documentation | `docs/description` | `docs/api-reference-chat` |
| Performance | `perf/description` | `perf/reduce-re-renders` |
| Refactoring | `refactor/description` | `refactor/extract-stream-reader` |
| Chore / CI | `chore/description` | `chore/update-eslint-config` |

```bash
git checkout -b feat/my-awesome-feature
```

### Branch Name Rules

- Use lowercase.
- Use hyphens (`-`) to separate words.
- Keep it concise but descriptive (3–6 words is ideal).
- Include the issue number if applicable: `fix/issue-42-stream-parsing`.

---

## Step 4: Make Your Changes

### 4.1 Find Something to Work On

- **Good First Issues:** Look for issues labeled [`good first issue`](https://github.com/cognikit-labs/cognikit/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). These are explicitly scoped for new contributors.
- **Help Wanted:** Issues labeled [`help wanted`](https://github.com/cognikit-labs/cognikit/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) are open for anyone to pick up.
- **Documentation:** Improving documentation is always a valuable contribution. Fix a typo, add an example, or clarify a confusing explanation.

> **Before starting work on an issue**, comment on the issue to let others know you're working on it. This prevents duplicate effort.

### 4.2 Understand the Codebase

Before diving in, read these documents:

1. **[Architecture Overview](../architecture/overview.md)** — Understand the monorepo structure, package dependencies, and how packages interact.
2. **[ADR 0003: Package Boundaries](../adr/0003-package-boundaries.md)** — Understand which code belongs in which package.
3. **[ADR 0006: API Design Philosophy](../adr/0006-api-design-philosophy.md)** — Understand the design principles that guide API design.
4. **[ADR 0007: Folder Structure](../adr/0007-folder-structure.md)** — Understand where files go.

### 4.3 Development Workflow

#### Running a Single Package in Dev Mode

```bash
# Build only the core package and its dependencies
pnpm turbo build --filter=@cognikit/core

# Run tests for a specific package
pnpm turbo test --filter=@cognikit/react

# Start dev mode (watch mode) for a specific package
cd packages/react
pnpm dev
```

#### Working Across Packages

If you're making changes that span multiple packages (e.g., adding a type to `@cognikit/core` that `@cognikit/react` needs to consume), you can run builds in dependency order:

```bash
# Build the entire dependency chain
pnpm turbo build --filter=@cognikit/react...
```

The `...` suffix means "and all dependencies".

#### TypeScript Project References

When you change a type in a lower-level package (e.g., `@cognikit/core`), TypeScript project references ensure that higher-level packages see the change when you run `tsc --build`. Your editor should pick this up automatically via the TypeScript language server.

### 4.4 Code Style

We use automated tooling to enforce code style. Don't worry about getting it perfect — the pre-commit hook and CI will catch and fix most issues.

- **Formatting and linting:** [Biome](https://biomejs.dev) handles both (run `pnpm format` to format, `pnpm lint` to check, `pnpm lint:fix` to auto-fix)
- **Supplemental linting:** A minimal ESLint flat config (`@cognikit/eslint-config`) covers two type-aware promise-safety rules Biome doesn't yet implement (`no-floating-promises`, `no-misused-promises`)
- **TypeScript:** Strict mode is enabled. All new code must compile without errors.

---

## Step 5: Run Tests and Checks

Before committing, run the full test suite and all checks:

```bash
# Run all tests across all packages
pnpm test

# Run type checking
pnpm typecheck

# Run linting
pnpm lint

# Run formatting check
pnpm format:check
```

### Running Specific Tests

```bash
# Run tests for a specific package
pnpm --filter @cognikit/react test

# Run a specific test file
pnpm --filter @cognikit/react vitest run src/__tests__/use-chat.test.ts

# Run tests in watch mode (re-runs on file changes)
pnpm --filter @cognikit/react vitest

# Run tests matching a pattern
pnpm --filter @cognikit/react vitest run -t "should handle streaming"
```

### Running a Single End-to-End Test

```bash
pnpm --filter @cognikit/e2e playwright test streaming.spec.ts
```

### Coverage

We aim for 90%+ line coverage on all packages. To generate a coverage report:

```bash
pnpm test --coverage
```

Open `coverage/index.html` in your browser to see a detailed report.

---

## Step 6: Add a Changeset

CogniKit uses [Changesets](https://github.com/changesets/changesets) to manage versioning and changelogs (see [ADR 0004: Release Strategy](../adr/0004-release-strategy.md)).

### What is a Changeset?

A changeset is a markdown file that describes your change and specifies which packages are affected and at what semver level. It lives in the `.changeset/` directory.

### When Do I Need a Changeset?

**You need a changeset if your PR includes a user-facing change:**

- A new feature
- A bug fix
- A breaking change
- A deprecation
- A performance improvement that users will notice

**You do NOT need a changeset for:**

- Typo fixes in documentation (non-code)
- Internal refactoring that doesn't change the public API
- Test-only changes
- CI/CD configuration changes
- Dependency updates that don't affect the public API (patch bumps of internal dev dependencies)

> **When in doubt, add a changeset.** The reviewer will let you know if it's unnecessary.

### How to Add a Changeset

Run the interactive CLI:

```bash
pnpm changeset
```

The CLI will guide you through:

1. **Select affected packages.** Use the spacebar to select packages, then press Enter.
2. **Choose the semver bump level.**
   - `patch` — Bug fixes
   - `minor` — New features (or breaking changes for 0.x packages; see ADR 0005)
   - `major` — Breaking changes (for 1.0+ packages)
3. **Write a changelog summary.** This is a human-readable description of your change. Write it for consumers, not for yourself.

Example changeset output (`.changeset/tasty-cats-sleep.md`):

```markdown
---
"@cognikit/react": patch
"@cognikit/agents": minor
---

### Added

- `useChat` hook now supports `onToolCall` callback for tool invocations.
- `@cognikit/agents` exposes a `tools` registry for registering tool handlers.

### Fixed

- `useChat` no longer re-renders on every keystroke when streaming a partial tool-call argument.
```

### Changeset Writing Tips

- **Be consumer-focused.** Write as if explaining the change to someone using CogniKit, not someone implementing it.
- **Use present tense.** "Fixes" not "Fixed", "Adds" not "Added".
- **Explain the "why".** "Adds `onError` callback to `useChat` so consumers can implement custom error recovery logic" is better than "Adds `onError` callback".
- **Mark breaking changes clearly.** Use `### Breaking Changes` as a heading.

---

## Step 7: Commit Your Changes

### Commit Message Format

We follow the [Conventional Commits](https://www.conventionalcommits.org) specification:

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

### Commit Types

| Type | Usage |
|---|---|
| `feat` | A new feature |
| `fix` | A bug fix |
| `docs` | Documentation only changes |
| `style` | Changes that don't affect code meaning (formatting, white-space) |
| `refactor` | A code change that neither fixes a bug nor adds a feature |
| `perf` | A code change that improves performance |
| `test` | Adding missing tests or correcting existing tests |
| `chore` | Changes to the build process, CI, or auxiliary tools |
| `ci` | Changes to CI configuration files and scripts |

### Commit Examples

```
feat(chat): add tool call support to useChat hook

Implements the `onToolCall` callback and `tools` registry for
registering and invoking tool handlers during chat interactions.

Closes #42
```

```
fix(react): prevent infinite re-render in useCompletion

The `useSyncExternalStore` subscription was being recreated on
every render due to an unstable callback reference. Fixed by
wrapping with useCallback.

Fixes #87
```

```
docs(contributing): add first contribution guide

Adds a comprehensive step-by-step guide for new contributors
covering fork, clone, branch, changeset, and PR workflow.
```

### Commit Rules

- Commits are linted by `commitlint` (via Husky pre-commit hook).
- The `type` and `scope` must be lowercase.
- The description must start with a lowercase letter.
- The description must not end with a period.
- The body is optional but recommended for non-trivial changes.

### Creating the Commit

```bash
git add .
git commit -m "feat(chat): add tool call support to useChat hook"
```

> If your commit fails the pre-commit hook (e.g., linting errors), fix the issues and try again. The hook runs Biome (format + lint, via lint-staged) and commitlint.

---

## Step 8: Push and Open a Pull Request

### 8.1 Push Your Branch

```bash
git push origin feat/my-awesome-feature
```

### 8.2 Open a Pull Request

1. Go to the [CogniKit repository](https://github.com/cognikit-labs/cognikit) on GitHub.
2. You'll see a banner suggesting you open a pull request from your recently pushed branch. Click **Compare & pull request**.
3. Fill out the PR template with:
   - **Description.** What does this PR do? Why is it needed?
   - **Related issues.** Link any issues this PR addresses (e.g., `Closes #42`).
   - **Type of change.** Bug fix, feature, documentation, etc.
   - **Testing.** How did you test this change? What tests did you add?
   - **Screenshots.** If applicable, add screenshots of UI changes.
   - **Checklist.** Confirm you've run tests, added a changeset, and followed the code style.

### 8.3 PR Template

Here's what the PR description should look like:

```markdown
## Description

Adds tool call support to the `useChat` hook, allowing consumers to register
tool handlers that are invoked when the AI model requests a tool call.

## Related Issues

Closes #42

## Type of Change

- [x] New feature (non-breaking change)
- [ ] Bug fix (non-breaking change)
- [ ] Breaking change (fix or feature that would cause existing functionality to change)
- [ ] Documentation update

## How Has This Been Tested?

- [x] Unit tests for `ChatManager.tools` registry
- [x] Integration test for `useChat` with tool calls
- [x] Manual testing in the playground app
- [x] TypeScript type tests for tool call types

## Checklist

- [x] I have run `pnpm test` and all tests pass
- [x] I have run `pnpm typecheck` and there are no type errors
- [x] I have run `pnpm lint` and there are no linting errors
- [x] I have added a changeset (`pnpm changeset`)
- [x] My code follows the project's code style
- [x] I have added tests that prove my fix/feature works
- [x] I have updated the documentation accordingly

## Screenshots

<!-- If applicable, add screenshots to help explain your changes. -->
```

---

## Step 9: What Happens Next

### 9.1 CI Checks

When you open a PR, GitHub Actions (`.github/workflows/ci.yml`) will run `Lint` first, then fan out `Type Check`, `Test`, `Build`, `Changeset Check`, and `Bundle Size` in parallel:

1. **Lint** — Runs Biome (formatting + most linting) across all packages. Fails on lint or formatting errors.
2. **Type Check** — Runs `tsc` across all packages. Fails on type errors.
3. **Test** — Runs the full test suite across all packages. Fails if any test fails.
4. **Build** — Builds all packages. Fails if there are build errors.
5. **Changeset Check** — Runs `pnpm changeset status` against `main`; fails if your PR changes a package without including a changeset (see [Step 6](#step-6-add-a-changeset) for when a changeset is required).
6. **Bundle Size** — Checks `@cognikit/core`'s built size against its budget via `size-limit`. Other packages' budgets apply once they're implemented.

All checks must pass before the PR can be merged. If a check fails:

1. Click the **Details** link next to the failed check to see the error log.
2. Fix the issue locally.
3. Commit and push the fix. The checks will re-run automatically.

### 9.2 Code Review

One or more maintainers will review your PR. Expect:

- **Questions** about your approach or implementation choices.
- **Suggestions** for alternative approaches that may be simpler, more performant, or more consistent with the codebase.
- **Requests for changes** — specific things to fix or improve.

Code review is a collaborative process. Don't take feedback personally — the goal is to produce the best possible code for CogniKit's consumers.

### 9.3 Iterate

Make requested changes and push them to the same branch. The PR will update automatically. Reply to review comments to let the reviewer know you've addressed their feedback.

### 9.4 Merge

Once all checks pass and a maintainer approves your PR, they will merge it. Congratulations! 🎉

After merge:

- Your changeset sits in `.changeset/` until a maintainer next runs `pnpm changeset version` (see [ADR 0004: Release Strategy](../adr/0004-release-strategy.md)) — this is a manual, maintainer-driven step, not something CI triggers automatically on every merge.
- When the maintainer then runs `pnpm release` to publish, your change goes out to npm along with anything else accumulated since the last release.
- Your name will appear in the changelog and on the GitHub release once that happens.

---

## Troubleshooting

### `pnpm install` fails

**Problem:** `pnpm install` exits with an error.

**Solutions:**

1. **Clear the pnpm store and retry:**
   ```bash
   pnpm store prune
   rm -rf node_modules
   pnpm install
   ```

2. **Verify your Node.js version:**
   ```bash
   node --version  # Should be ≥ 20.0.0
   ```

3. **Verify your pnpm version:**
   ```bash
   pnpm --version  # Should be ≥ 9.0.0
   ```

4. **Enable Corepack** (if pnpm is not the expected version):
   ```bash
   corepack enable
   corepack prepare pnpm@9 --activate
   ```

### TypeScript errors after `pnpm install`

**Problem:** Editor shows TypeScript errors that don't seem related to your changes.

**Solution:** Rebuild project references:

```bash
pnpm turbo build --force
```

This forces a full rebuild of all packages, regenerating declaration files and resolving project references.

### Tests fail locally but pass in CI

**Problem:** Tests pass in CI but fail on your machine (or vice versa).

**Solutions:**

1. **Clear caches:**
   ```bash
   pnpm turbo clean
   pnpm install
   pnpm test
   ```

2. **Check environment differences:**
   - Node.js version (`node --version`)
   - pnpm version (`pnpm --version`)
   - Operating system (macOS vs Linux — rare but possible with path handling)

3. **Run with fresh state:**
   ```bash
   pnpm vitest run --no-cache
   ```

### Changeset Bot says my PR needs a changeset

**Problem:** The Changeset Bot (GitHub Actions) comments on your PR saying a changeset is required.

**Solution:**

1. Run `pnpm changeset` locally and follow the prompts.
2. Commit the generated file in `.changeset/`.
3. Push the commit.
4. The bot will automatically update its status.

If you believe your PR does NOT need a changeset (e.g., it's a typo fix in docs or a CI change), comment on the PR explaining why, and a maintainer can override the bot.

### Merge conflicts

**Problem:** Your PR has merge conflicts with `main`.

**Solution:**

1. Sync your fork:
   ```bash
   git checkout main
   git pull upstream main
   git push origin main
   ```

2. Rebase your branch:
   ```bash
   git checkout feat/my-awesome-feature
   git rebase main
   ```

3. Resolve conflicts. For `pnpm-lock.yaml`, prefer regenerating:
   ```bash
   git checkout main -- pnpm-lock.yaml
   pnpm install
   git add pnpm-lock.yaml
   git rebase --continue
   ```

4. Force-push the rebased branch:
   ```bash
   git push --force-with-lease origin feat/my-awesome-feature
   ```

---

## Need Help?

### Resources

- **[CogniKit Documentation](https://cognikit.dev/docs)** — Full documentation site.
- **[Architecture Decision Records](../adr/)** — Understand the "why" behind architectural decisions.
- **[Architecture Overview](../architecture/overview.md)** — High-level technical architecture.
- **[GitHub Issues](https://github.com/cognikit-labs/cognikit/issues)** — Report bugs or request features.

### Community

- **[GitHub Discussions](https://github.com/cognikit-labs/cognikit/discussions)** — Ask questions, share ideas, and discuss CogniKit with the community.
- **[Discord Server](https://discord.gg/cognikit)** — Real-time chat with maintainers and contributors.

### Stuck?

If you're stuck or unsure about anything, open a [GitHub Discussion](https://github.com/cognikit-labs/cognikit/discussions) with the **Q&A** category and tag it with `contributing`. The maintainers and community are happy to help!

---

## Thank You!

Every contribution matters, whether it's a typo fix, a new feature, or a bug report. Thank you for taking the time to contribute to CogniKit. We're excited to see what you build! 🚀

---

*Last updated: 2025-07-19*
