# Contributing to CogniKit

Welcome, and thank you for your interest in contributing to CogniKit! 🎉

We're building the frontend platform for production-ready AI applications, and we're excited to have you aboard. Whether you're fixing a typo, adding documentation, proposing a new feature, or building an entire adapter for your favorite framework — every contribution matters.

## Code of Conduct

Before diving in, please read our [Code of Conduct](./CODE_OF_CONDUCT.md). We're committed to providing a welcoming and safe environment for everyone.

---

## Prerequisites

- **Node.js** 20+ (we recommend using [fnm](https://github.com/Schniz/fnm) or [nvm](https://github.com/nvm-sh/nvm))
- **pnpm** 9+ ([install instructions](https://pnpm.io/installation))
- **Git** 2.30+

---

## Development Environment Setup

```bash
# 1. Clone the repository
git clone https://github.com/cognikit-labs/cognikit.git
cd cognikit

# 2. Install dependencies
pnpm install

# 3. Build all packages
pnpm build

# 4. Run the test suite to verify everything works
pnpm test
```

---

## Useful Commands

| Command | Description |
| ------- | ----------- |
| `pnpm dev` | Start development mode across all packages (watch mode + hot reload) |
| `pnpm build` | Build all packages for production |
| `pnpm test` | Run the full test suite |
| `pnpm test -- --watch` | Run tests in watch mode |
| `pnpm test -- --coverage` | Run tests with coverage report |
| `pnpm lint` | Lint all packages with Biome |
| `pnpm format` | Format all files with Biome |
| `pnpm typecheck` | Run TypeScript type checking across all packages |
| `pnpm changeset` | Create a new changeset for your contribution |
| `pnpm changeset version` | Consume changesets and bump versions (maintainers only) |
| `pnpm clean` | Remove all build artifacts and node_modules |

---

## Commit Conventions

We follow [Conventional Commits](https://www.conventionalcommits.org/) to keep our history clean and enable automatic changelog generation.

### Format

```
<type>[optional scope]: <description>

[optional body]

[optional footer(s)]
```

### Types

| Type | When to Use |
| ---- | ----------- |
| `feat` | A new feature |
| `fix` | A bug fix |
| `docs` | Documentation only changes |
| `style` | Changes that don't affect the meaning of the code (formatting, etc.) |
| `refactor` | A code change that neither fixes a bug nor adds a feature |
| `perf` | A code change that improves performance |
| `test` | Adding missing tests or correcting existing tests |
| `chore` | Changes to the build process or auxiliary tools |
| `ci` | Changes to CI configuration files and scripts |

### Scope

Use the package name as the scope (e.g., `core`, `react`, `vue`). For repo-wide changes, use `repo`.

### Examples

```
feat(core): add abort signal support to streaming pipeline
fix(react): handle empty messages array in useChat
docs(repo): update contributing guide with changeset instructions
chore(core): bump TypeScript to 5.4
test(react): add unit tests for useThread hook
```

---

## Adding a Changeset

We use [Changesets](https://github.com/changesets/changesets) to manage versioning and changelogs. **Every PR that changes packages must include a changeset.**

```bash
pnpm changeset
```

You'll be prompted to:

1. **Select packages** — Choose which packages your change affects (use space to select, enter to confirm)
2. **Choose bump type** — `major` (breaking), `minor` (new feature), or `patch` (bug fix)
3. **Write a summary** — A clear description of the change (this appears in the changelog)

This creates a `.md` file in the `.changeset/` directory. Commit it with your PR.

### When to Skip a Changeset

- Documentation-only changes to repo-level docs (README, CONTRIBUTING, etc.)
- CI configuration changes
- Changes to examples or the playground

---

## Pull Request Process

Follow these steps to submit a contribution:

### 1. Find or Create an Issue

Before writing code, check if there's an [existing issue](https://github.com/cognikit-labs/cognikit/issues) for what you want to work on. If not, create one describing the problem or feature. This lets maintainers provide early feedback and prevents wasted effort.

### 2. Create a Branch

```bash
git checkout -b feat/my-feature   # or fix/my-bug, docs/my-docs, etc.
```

Branch naming convention: `<type>/<short-description>`.

### 3. Write Code and Tests

- Follow our [API Guidelines](./API_GUIDELINES.md) and [Design Principles](./DESIGN_PRINCIPLES.md)
- Write tests for new functionality (we target 80%+ coverage for new code)
- Update or add documentation if your change affects public APIs
- Ensure `pnpm typecheck`, `pnpm lint`, and `pnpm test` all pass

### 4. Add a Changeset

```bash
pnpm changeset
```

Commit the generated file in `.changeset/`.

### 5. Pass CI

Push your branch and open a PR against `main`. Our CI pipeline will:

- Run linting and formatting checks
- Run the full typecheck
- Run the test suite across all packages
- Build all packages

All checks must pass before review.

### 6. Code Review

A maintainer will review your PR. Expect constructive feedback — we want to help you ship great code! Address feedback by pushing additional commits to your branch. Prefer small, incremental commits over force-pushing.

### 7. Merge

Once approved, a maintainer will squash-merge your PR. Your changeset will be consumed in the next release cycle.

---

## Adding a New Package

Want to add a new framework adapter or utility package? Here's the process:

### 1. Propose via Issue

Create an issue describing the package, its purpose, and why it belongs in the CogniKit monorepo. Get maintainer approval before writing code.

### 2. Scaffold the Package

```bash
mkdir packages/my-package
cd packages/my-package
pnpm init
```

Use this `package.json` template:

```json
{
  "name": "@cognikit/my-package",
  "version": "0.0.0",
  "description": "...",
  "license": "MIT",
  "type": "module",
  "main": "./dist/index.cjs",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "import": "./dist/index.js",
      "require": "./dist/index.cjs",
      "types": "./dist/index.d.ts"
    }
  },
  "files": ["dist", "README.md", "LICENSE"],
  "scripts": {
    "prepack": "cp ../../LICENSE ./LICENSE",
    "build": "tsup",
    "dev": "tsup --watch",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "peerDependencies": {
    "@cognikit/core": "workspace:*"
  }
}
```

If your package's `files` array declares `"LICENSE"` (recommended — see the `prepack` script above), you don't need to add a `LICENSE` file to the package directory yourself: `prepack` copies the repo root's `LICENSE` into place automatically before `npm pack`/`npm publish`. Without it, npm silently omits the missing file from the tarball rather than erroring — `@cognikit/core` shipped without a `LICENSE` for this exact reason until it was caught via `npm pack` and fixed.

### 3. Add Configuration

Add a `tsconfig.json` extending `../../tsconfig.base.json` and a `tsup.config.ts` for the build.

### 4. Register with the Monorepo

- Add the package to `pnpm-workspace.yaml` (if not auto-detected)
- Add a workspace reference in the root `package.json` scripts if needed
- Register the package in `turbo.json` pipeline

### 5. Submit a PR

Include the full package scaffold, configuration, and at minimum a working proof-of-concept with tests.

---

## Project Structure

```
cognikit/
├── .changeset/              # Changesets for versioning
├── .github/
│   ├── workflows/           # CI/CD pipelines
│   └── ISSUE_TEMPLATE/      # Issue templates
├── apps/
│   └── playground/           # Interactive demo app
├── docs/
│   └── api/                 # API reference documentation
├── examples/                # Example projects
│   ├── next-chat/
│   ├── node-cli/
│   └── vite-voice/
├── packages/
│   ├── core/                # @cognikit/core — Framework-agnostic runtime
│   │   ├── src/
│   │   │   ├── types/       # Message, ToolCall, Stream types
│   │   │   ├── protocol/    # SSE/WS streaming protocol
│   │   │   ├── utils/       # Parsers, formatters, helpers
│   │   │   └── state/       # XState state machines
│   │   └── test/
│   └── react/               # @cognikit/react — React hooks & components
│       ├── src/
│       │   ├── hooks/       # useChat, useThread, useToolCall, useArtifact, useVoice
│       │   ├── components/  # ChatMessages, ChatInput, ArtifactCard, etc.
│       │   ├── contexts/    # ChatContext, ThreadContext
│       │   └── devtools/    # Inspector, trace viewer
│       └── test/
├── biome.json               # Biome (linter + formatter) config
├── commitlint.config.js     # Commit message linting
├── package.json             # Root workspace config
├── pnpm-workspace.yaml      # pnpm workspace definition
├── tsconfig.base.json       # Shared TypeScript config
├── turbo.json               # Turborepo pipeline config
└── vitest.workspace.ts      # Vitest workspace config
```

---

## Where to Get Help

- 📖 **Documentation**: Start with the [README](./README.md) and [Design Principles](./DESIGN_PRINCIPLES.md)
- 💬 **GitHub Discussions**: [Ask questions](https://github.com/cognikit-labs/cognikit/discussions) on our forum
- 🗨️ **Discord**: [Join our server](https://discord.gg/cognikit) for real-time chat
- 🐛 **Issues**: [Browse existing issues](https://github.com/cognikit-labs/cognikit/issues) or open a new one

When asking for help, please provide:

- **What you're trying to do**
- **What you've already tried**
- **Relevant code snippets** (minimal reproduction)
- **Your environment** (Node version, pnpm version, OS)

Happy coding! 🚀
