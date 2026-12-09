# Architecture Overview

Why the CogniKit repository is structured the way it is. For a walkthrough of the code itself — every file, reading order, the request traced end to end — see the [Codebase Guide](../codebase-guide.md).

## Table of Contents

1. [Scope](#scope)
2. [Packages](#packages)
3. [Build](#build)
4. [Testing](#testing)
5. [Tooling and Configuration](#tooling-and-configuration)
6. [How the React Hook Is Built](#how-the-react-hook-is-built)
7. [Future Directions](#future-directions)
8. [References](#references)

---

## Scope

CogniKit is the frontend half of AI chat for apps that bring their own backend ([ADR 0008](../adr/0008-bring-your-own-backend.md)). The only interface between the two halves is the [CogniKit protocol](../protocol.md):

```
   your backend (any language): models, agents, tools, keys
        ▲  POST JSON  │  SSE chunks
        │             ▼
   @cognikit/core          request pipeline, protocol decoding and validation,
        ▲                  reply assembly, retry, middleware, chatMachine
        │  (same package, subpath)
   @cognikit/core/react    useChat — the only place React is imported
```

Everything model-related stays in the backend. That keeps the frontend packages small, makes them independent of any provider's API changes, and lets the backend be written in any language.

---

## Packages

| Package | State | Responsibility | Constraints |
|---|---|---|---|
| `@cognikit/core` (main entry) | Published | Talking to the backend: request body, stream decoding and validation, reply assembly, retry, middleware, multi-turn state (`chatMachine`). | No UI framework; one runtime dependency (`xstate`). Runs in browsers, Node.js 18+, Deno, Bun and edge runtimes using only Web APIs (`fetch`, `ReadableStream`, `TextDecoder`). |
| `@cognikit/core/react` (subpath) | Built | `useChat`. | React 18/19 as an *optional* peer dependency. Only `src/react/` may import React (lint rule + test). |

Rules:

1. **Dependencies point down.** Framework bindings use the main entry; the main entry never imports a binding or a framework.
2. **A package exists only when it has code.** No scaffolds for planned features; the roadmap is the place for plans.
3. **One package.** Framework bindings are subpaths (`@cognikit/core/react`), so users install one thing and the versions can never drift apart.

`apps/playground` is a private Vite app for trying the packages; it is never published.

---

## Build

- Each package builds with plain TypeScript: `tsc -b`, emitting ES2022 **ESM only** plus `.d.ts` files and source maps into `dist/`. There is no bundler and no CommonJS output; every supported runtime loads ESM.
- `package.json` `exports` maps the package root to `dist/index.js` and `dist/index.d.ts`, so `src/index.ts` is the whole public API.
- Shared compiler settings live in `tsconfig.base.json` (`strict`, `moduleResolution: "bundler"`, `verbatimModuleSyntax`, `isolatedModules`, `composite`). Package `tsconfig.json` files extend it and only set paths (React packages also set `jsx` and DOM libs).
- Because of `moduleResolution: "bundler"` with ESM output, relative imports in source use `.js` extensions.
- Turborepo (`turbo.json`) runs `build`, `typecheck`, `lint` and `test` across packages in dependency order (`^build`) and caches the results.
- `@cognikit/core` has a size budget of **18 KB** (minified + brotli, with dependencies), checked in CI with `size-limit`; it is about 15 KB today, mostly `xstate`.

---

## Testing

- **Unit tests** with Vitest, next to the code in `src/__tests__/`, one file per module. They run in Node with `fetch` mocked or real local streams — no network.
- **Protocol tests** (`protocol.test.ts`) cover every chunk type and every way a backend can send bad data.
- **Fuzz tests** (`fuzz/`) use `fast-check` to split sample protocol streams at random byte offsets — including inside multi-byte UTF-8 characters — and check the decoded chunks never change.
- Coverage of `@cognikit/core` is about 95%.

The tests map and commands are in the [Codebase Guide](../codebase-guide.md#tests-map).

---

## Tooling and Configuration

One root config per tool; packages add overrides only when they must.

| Tool | Config | Per-package |
|---|---|---|
| TypeScript | `tsconfig.base.json` | `packages/*/tsconfig.json` (extends base) |
| Biome (lint + format) | `biome.json` | none |
| Vitest | `vitest.workspace.ts` | `packages/*/vitest.config.ts` |
| Turborepo | `turbo.json` | none |
| pnpm workspaces | `pnpm-workspace.yaml` (`apps/*`, `packages/*`) | — |
| Git hooks | `.husky/`, `.lintstagedrc.js`, `commitlint.config.js` | — |
| Versioning | `.changeset/` | — |
| CI | `.github/workflows/ci.yml` | — |

What runs when (hooks, CI, release) is listed in the [Codebase Guide](../codebase-guide.md#what-runs-automatically).

---

## How the React Hook Is Built

`useChat` is split in two so its logic is testable without React or a DOM:

- `src/react/chat-store.ts` — a framework-free store: a `chatMachine` actor driven by `streamChat()`, plus the draft reply, stop/retry and tool round trips. It exposes `subscribe`/`getSnapshot` (with a cached snapshot) and actions.
- `src/react/use-chat.ts` — creates one store per component and connects it with React's `useSyncExternalStore`. No `@xstate/react` needed.

A Vue or Svelte binding would reuse the same store with its own reactivity primitive, as another subpath (`@cognikit/core/vue`).

---

## Future Directions

Possibilities, not commitments — the [Roadmap](../../ROADMAP.md) has what's planned.

- **Other transports.** The protocol is carried by HTTP with SSE (default) or WebSocket (`stream/websocket.ts`), both behind the `Transport` interface (`stream/transport.ts`); retry, timeout, stop and middleware sit above it. A backend-initiated push (messages without a request) would need new protocol rules first. WebRTC (real-time audio) is out of scope until voice is on the roadmap.
- **Other frameworks.** The chat store holds all hook logic, so Vue or Svelte bindings would be thin subpaths (`@cognikit/core/vue`) over it, added only on demand.
- **React Server Components.** `@cognikit/core/react` may later offer server-component-friendly primitives.

---

## References

- [ADR 0001: Use Turborepo](../adr/0001-use-turborepo.md)
- [ADR 0002: Use pnpm](../adr/0002-use-pnpm.md)
- [ADR 0003: Package Boundaries](../adr/0003-package-boundaries.md) (superseded by ADR 0008)
- [ADR 0004: Release Strategy](../adr/0004-release-strategy.md)
- [ADR 0005: Versioning Strategy](../adr/0005-versioning-strategy.md)
- [ADR 0006: API Design Philosophy](../adr/0006-api-design-philosophy.md)
- [ADR 0007: Folder Structure](../adr/0007-folder-structure.md)
- [ADR 0008: Bring Your Own Backend](../adr/0008-bring-your-own-backend.md)
- [CogniKit protocol](../protocol.md)
- [Codebase Guide](../codebase-guide.md)

---

*Last updated: 2026-12-04*
