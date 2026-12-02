# API Guidelines

Conventions for designing public APIs in `@cognikit` packages. They describe how the existing API in `@cognikit/core` is built and the rules new APIs (such as hooks in `@cognikit/core/react`) should follow. For code style (imports, comments, tests), see [AGENTS.md](./AGENTS.md#conventions).

---

## Naming

- **Functions** are verbs in `camelCase`: `streamChat`, `runChat`, `parseSSEStream`, `decodeChunk`.
- **Factories** start with `create`: `createDedupCache`.
- **Built-in middleware** end in `Middleware`: `authMiddleware`, `debugMiddleware`.
- **React hooks** follow `useXxx`: `useChat`. Hooks that read part of a larger state use a qualifier, e.g. `useChatMessage(id)`.
- **Components** use `PascalCase` and say what they render.
- **Types and interfaces** use `PascalCase` with no `I` prefix: `Message`, `StreamChunk`, `ChatOptions`. Union string types use lowercase-hyphenated values: `'text-delta'`, `'tool-calls'`.
- **Type parameters** are descriptive: `TPayload`, not `T`.
- **Callbacks** use `onXxx`. The existing ones are `onChunk(chunk: StreamChunk)`, `onFinish(response: ChatResponse)` and `onError(error: Error)` on `runChat()`; new APIs reuse these names for the same meaning.
- **Error codes** are `SCREAMING_SNAKE_CASE` strings (see Errors below).

## Exports

- **Named exports only**, no `export default`.
- **One entry point per package.** Everything public is re-exported from `src/index.ts`, which `package.json` `exports` maps to `dist/index.js`. Anything not exported there is internal and may change freely. Don't add subpath exports until a package is large enough that tree shaking demonstrably fails.
- **Types** are exported with `export type { … }`, and imported with `import type`.

## Options and return values

- A function takes **one options object** when it has more than one or two parameters (`runChat(options)`, `streamChat(options)`). New options are optional, so adding one isn't a breaking change.
- Option names match the [protocol](./docs/protocol.md) and the types (`maxTokens`, `toolChoice`, `abortSignal`) — one name per concept across the whole API.
- **Streaming APIs return an async iterable** (`streamChat()` yields `StreamChunk`s). A convenience API that runs to completion returns `{ abort, done }`, where `done` is a promise (`runChat()`).
- **Cancellation:** every async operation accepts an `abortSignal`; aborting must also stop the network request.

## Errors

- **Streams never throw for bad data.** Network failures, HTTP errors and off-spec backend output become `error` chunks with a machine-readable `code` and a readable `error` message that says what was wrong (e.g. which field is missing).
- **Promise APIs reject with an `Error`.** `runChat().done` rejects when an `error` chunk arrives, and calls `onError`.
- **Codes in use:** `STREAM_ERROR` (request failed after retries), `TIMEOUT` (backend silent for `timeout` ms, retries exhausted), `STREAM_INTERRUPTED` (failed after output arrived; not retried), `ABORTED`, `PARSE_ERROR` (backend sent invalid JSON), `INVALID_CHUNK` (backend chunk missing a required field). A backend may send its own codes in its `error` chunks. Adding a code is fine; changing what an existing one means is a breaking change.
- **Hooks** return errors in their state (`error`) rather than throwing; `useChat` also calls `onError`.

## Components and hooks (`@cognikit/core/react`)

- **Headless first:** hooks own the state and logic; components are thin and optional.
- **Logic lives in a framework-free store** (like `src/react/chat-store.ts`); the hook only subscribes React to it with `useSyncExternalStore`. Test behavior on the store.
- **Hook state comes from `chatMachine`.** Expose one `status` value mirroring its states (`idle`, `connecting`, `streaming`, `done`, `error`, `aborted`) rather than several overlapping booleans, as `useChat` does.
- **Only `src/react/` imports React**, so the main entry stays framework-free.
- **Visual components** accept `className`, `style` and `ref` (React 19 passes `ref` as a regular prop), and render no styles of their own beyond what's needed to work.

## Documentation

- Every export should have a short JSDoc comment saying what it does. Main entry points (`streamChat`, `runChat`, hooks) include an `@example`.
- Each package's `README.md` is its API reference: installation, quick start, and a table of every export.
- Changes to the request or response format are documented in [docs/protocol.md](./docs/protocol.md) in the same PR.

## Deprecation

- Mark with `@deprecated` and name the replacement: `@deprecated Use \`streamChat\` instead.`
- Keep a deprecated API working for at least one minor release before removing it, and say so in the changeset.

## Breaking changes

- **Before 1.0** (now): breaking changes may ship in a **minor** release. The changeset must include a `### Breaking Changes` section with what changed and how to migrate.
- **From 1.0:** breaking changes only in major releases, with before/after examples in the release notes, and a codemod when the change is mechanical.
- Changing the protocol (request body or chunk shapes) is a breaking change for every backend. Adding an optional request field or a new chunk type is not — clients skip unknown chunk types.

## Compatibility

`@cognikit/core` targets ES2022 runtimes: modern browsers, Node.js 18+, Deno, Bun and Cloudflare Workers. `@cognikit/core/react` needs React 18 or 19, declared as an optional peer dependency.

---

**Last updated**: 2026-12-02
