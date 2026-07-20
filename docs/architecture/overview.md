# Architecture Overview

This document provides a comprehensive overview of the CogniKit architecture — how packages are organized, how they interact, how the code is built and tested, and the design principles that guide every technical decision.

---

## Table of Contents

1. [Monorepo Structure](#monorepo-structure)
2. [Package Dependency Graph](#package-dependency-graph)
3. [Build Pipeline](#build-pipeline)
4. [Testing Strategy](#testing-strategy)
5. [How Packages Interact](#how-packages-interact)
6. [Module Resolution Strategy](#module-resolution-strategy)
7. [Bundle Strategy](#bundle-strategy)
8. [Configuration Philosophy](#configuration-philosophy)
9. [Future Directions](#future-directions)

---

## Monorepo Structure

```
cognikit/
│
├── apps/                              # Applications (not published)
│   ├── docs/                          # Documentation site (VitePress)
│   │   ├── src/
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── playground/                    # Interactive playground
│       ├── src/
│       ├── package.json
│       └── tsconfig.json
│
├── packages/                          # Library packages (published to npm)
│   ├── core/                          # @cognikit/core
│   │   ├── src/
│   │   │   ├── index.ts              # Public API barrel
│   │   │   ├── observable.ts         # Observable state primitives
│   │   │   ├── stream.ts             # Streaming protocol types
│   │   │   ├── events.ts             # Event system
│   │   │   ├── types.ts              # Shared type definitions
│   │   │   └── __internal__/         # Private implementation
│   │   │       ├── scheduler.ts
│   │   │       └── symbol-registry.ts
│   │   ├── tests/
│   │   │   ├── observable.test.ts
│   │   │   ├── stream.test.ts
│   │   │   └── events.test.ts
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   ├── runtime/                       # @cognikit/runtime
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── stream-consumer.ts    # SSE / WebSocket stream parser
│   │   │   ├── state-sync.ts         # State synchronization logic
│   │   │   ├── lifecycle.ts          # Hook lifecycle manager
│   │   │   ├── error-handler.ts      # Error classification and recovery
│   │   │   └── __internal__/
│   │   │       ├── connection-pool.ts
│   │   │       └── reconnection.ts
│   │   ├── tests/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   ├── chat/                          # @cognikit/chat
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── chat-manager.ts       # Chat state machine
│   │   │   ├── message-queue.ts      # Message ordering / deduplication
│   │   │   ├── context-builder.ts    # Context window management
│   │   │   ├── types.ts
│   │   │   └── __internal__/
│   │   ├── tests/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   ├── completion/                    # @cognikit/completion
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── completion-manager.ts
│   │   │   ├── text-processor.ts
│   │   │   ├── types.ts
│   │   │   └── __internal__/
│   │   ├── tests/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   ├── thread/                        # @cognikit/thread
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── thread-manager.ts     # Conversation thread state
│   │   │   ├── fork-branch.ts        # Thread forking / branching
│   │   │   ├── persistence.ts        # Thread persistence interface
│   │   │   ├── types.ts
│   │   │   └── __internal__/
│   │   ├── tests/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   ├── react/                         # @cognikit/react
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── hooks/
│   │   │   │   ├── use-chat.ts       # Wraps @cognikit/chat
│   │   │   │   ├── use-completion.ts # Wraps @cognikit/completion
│   │   │   │   ├── use-thread.ts     # Wraps @cognikit/thread
│   │   │   │   └── use-stream.ts     # Low-level stream hook
│   │   │   ├── components/
│   │   │   │   ├── chat.tsx          # <Chat.Root>, <Chat.MessageList>, etc.
│   │   │   │   ├── completion.tsx    # <Completion.Root>, etc.
│   │   │   │   ├── thread.tsx        # <Thread.Root>, etc.
│   │   │   │   └── primitives/
│   │   │   │       ├── slot.tsx      # asChild / Slot pattern
│   │   │   │       └── provider.tsx  # Context provider utility
│   │   │   ├── types.ts
│   │   │   └── __internal__/
│   │   ├── tests/
│   │   │   ├── hooks/
│   │   │   └── components/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   ├── devtools/                      # @cognikit/devtools
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── inspector.ts          # State inspector
│   │   │   ├── logger.ts             # Structured logging
│   │   │   ├── timeline.ts           # Event timeline visualization data
│   │   │   └── __internal__/
│   │   ├── tests/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── README.md
│   │   └── CHANGELOG.md
│   │
│   └── observability/                 # @cognikit/observability
│       ├── src/
│       │   ├── index.ts
│       │   ├── tracing.ts            # OpenTelemetry integration
│       │   ├── metrics.ts            # Usage metrics collection
│       │   ├── spans.ts              # Span lifecycle management
│       │   └── __internal__/
│       ├── tests/
│       ├── package.json
│       ├── tsconfig.json
│       ├── README.md
│       └── CHANGELOG.md
│
├── examples/                          # Standalone example applications
│   ├── nextjs-chat/                   # Next.js App Router + CogniKit
│   ├── vite-react-streaming/          # Vite + React streaming demo
│   └── nodejs-cli/                    # CLI tool using core packages
│
├── docs/                              # Documentation
│   ├── adr/                           # Architecture Decision Records
│   ├── architecture/                  # Architecture documentation
│   ├── contributing/                  # Contribution guides
│   └── guides/                        # Usage guides
│
├── tooling/                           # Shared tooling configuration
│   ├── eslint/
│   │   └── base.config.mjs
│   ├── prettier/
│   │   └── index.mjs
│   ├── typescript/
│   │   ├── base.json
│   │   ├── react.json                # Extends base with jsx settings
│   │   └── node.json                 # Extends base with Node.js types
│   └── vitest/
│       └── base.config.ts
│
├── .changeset/                        # Changesets configuration
│   └── config.json
│
├── .github/                           # GitHub-specific configuration
│   ├── workflows/
│   │   ├── ci.yml                     # Main CI pipeline
│   │   ├── release.yml                # Release + publish workflow
│   │   └── examples.yml               # Build and test examples
│   └── CODEOWNERS
│
├── turbo.json                         # Turborepo pipeline definition
├── pnpm-workspace.yaml                # pnpm workspace definition
├── package.json                       # Root package.json (scripts, devDeps)
├── tsconfig.base.json                 # Shared TypeScript root config
├── eslint.config.mjs                  # Root ESLint flat config
├── vitest.workspace.ts                # Vitest workspace definition
├── .gitignore
├── .npmrc
├── .nvmrc
├── LICENSE
└── README.md
```

---

## Package Dependency Graph

The dependency graph is designed as a layered architecture. Packages at lower layers have no knowledge of packages at higher layers. This enforces clean separation and prevents circular dependencies.

```
┌──────────────────────────────────────────────────────────┐
│                                                          │
│  LAYER 0: FOUNDATION                                     │
│                                                          │
│  ┌──────────────────────────────────────────────────┐    │
│  │                  @cognikit/core                      │    │
│  │  • Observable state primitives                    │    │
│  │  • Streaming protocol types                        │    │
│  │  • Event system                                    │    │
│  │  • Zero external dependencies                      │    │
│  └──────────────┬───────────────────────────────────┘    │
│                 │                                         │
├─────────────────┼─────────────────────────────────────────┤
│                 │                                         │
│  LAYER 1: RUNTIME                                        │
│                 │                                         │
│  ┌──────────────▼───────────────┐  ┌──────────────────┐   │
│  │      @cognikit/runtime          │  │@cognikit/          │   │
│  │  • Stream consumption         │  │  devtools        │   │
│  │  • State synchronization      │  │  (optional)      │   │
│  │  • Lifecycle management       │  └──────────────────┘   │
│  │  • Error handling             │  ┌──────────────────┐   │
│  └──────────────┬───────────────┘  │@cognikit/           │   │
│                 │                  │  observability    │   │
├─────────────────┼──────────────────│  (optional)       │   │
│                 │                  └──────────────────┘   │
│  LAYER 2: FEATURES                                       │
│                 │                                         │
│     ┌───────────┼───────────┐                            │
│     │           │           │                            │
│  ┌──▼───┐  ┌───▼────┐  ┌──▼─────┐                       │
│  │ chat │  │compl.  │  │ thread │                       │
│  └──┬───┘  └───┬────┘  └──┬─────┘                       │
│     │          │           │                             │
├─────┼──────────┼───────────┼─────────────────────────────┤
│     │          │           │                             │
│  LAYER 3: FRAMEWORK BINDINGS                             │
│     │          │           │                             │
│     └──────────┼───────────┘                             │
│                │                                         │
│     ┌──────────▼───────────┐                             │
│     │    @cognikit/react      │                             │
│     │  • useChat()          │                             │
│     │  • useCompletion()    │                             │
│     │  • useThread()        │                             │
│     │  • <Chat.Root> etc.   │                             │
│     └───────────────────────┘                             │
│                                                          │
│  (Future: @cognikit/vue, @cognikit/svelte, @cognikit/solid)   │
│                                                          │
└──────────────────────────────────────────────────────────┘
```

### Layer Descriptions

| Layer | Packages | Responsibility | Key Constraint |
|---|---|---|---|
| **0: Foundation** | `@cognikit/core` | Define the observable primitives, type system, event bus, and streaming protocol contracts that every other package builds on. | Zero external dependencies. Zero framework knowledge. Must work in Node.js, browser, and edge runtimes. |
| **1: Runtime** | `@cognikit/runtime`, `@cognikit/devtools`, `@cognikit/observability` | Consume streams, manage reactive state, provide debugging and monitoring infrastructure. | No framework dependencies. Depends only on `@cognikit/core`. |
| **2: Features** | `@cognikit/chat`, `@cognikit/completion`, `@cognikit/thread` | Implement specific AI interaction patterns as framework-agnostic state machines. | No framework dependencies. Depends on `@cognikit/runtime`. Each feature package is self-contained. |
| **3: Framework Bindings** | `@cognikit/react` (future: `vue`, `svelte`, `solid`) | Adapt framework-agnostic features to framework-specific idioms (React hooks, Vue composables, Svelte stores). | Must not contain AI logic. Only adapts and renders. |

### Dependency Rules

1. **Downward only.** A package can only depend on packages in lower layers. `@cognikit/react` can depend on `@cognikit/chat`, but `@cognikit/chat` cannot depend on `@cognikit/react`.
2. **No skipping.** A feature package (`chat`) depends on `runtime`, not directly on `core`. This keeps the dependency chain linear and predictable.
3. **Peer dependencies.** Framework packages (`react`) declare `react` as a peer dependency, not a direct dependency. The consumer provides the React version.
4. **No circular dependencies.** Enforced by pnpm's strict resolution and validated in CI via `pnpm ls --depth=10 | grep -E "│ ├─┬|│ ├──"` with circular dependency detection tools.

---

## Build Pipeline

### Overview

The build pipeline transforms TypeScript source into distributable JavaScript, type declarations, and (for framework packages) React/Vue/Svelte components.

```
Source (TypeScript)
    │
    ▼
┌─────────────────────────────────────┐
│  1. TypeScript Compilation (tsc)     │
│     • Type checking                  │
│     • Declaration file generation    │
│     • Project references            │
└──────────────┬──────────────────────┘
               │
               ▼
┌─────────────────────────────────────┐
│  2. Bundling (tsup / esbuild)        │
│     • ESM output (import/export)     │
│     • CJS output (require/module)    │
│     • Tree shaking                   │
│     • Minification (production only) │
└──────────────┬──────────────────────┘
               │
               ▼
┌─────────────────────────────────────┐
│  3. Output                           │
│     dist/                            │
│     ├── index.js      (CJS)         │
│     ├── index.mjs     (ESM)         │
│     └── index.d.ts    (Types)       │
└─────────────────────────────────────┘
```

### Tool: tsup (powered by esbuild)

We use [tsup](https://tsup.egoist.dev) as our bundler, which wraps esbuild with TypeScript support and declaration file generation. Key configuration:

```typescript
// packages/core/tsup.config.ts
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,                    // Generate .d.ts via tsc
  splitting: false,             // Single-file output per format
  sourcemap: true,
  clean: true,                  // Clean dist/ before build
  treeshake: true,
  minify: process.env.NODE_ENV === 'production',
  external: [                   // Don't bundle these
    'react',
    'react-dom',
    /^@cognikit\//,
  ],
});
```

### Dual Output: ESM + CJS

Every package produces both ESM and CJS output:

```jsonc
// package.json exports field
{
  "name": "@cognikit/chat",
  "type": "module",
  "main": "./dist/index.js",       // CJS entry
  "module": "./dist/index.mjs",    // ESM entry
  "types": "./dist/index.d.ts",    // TypeScript declarations
  "exports": {
    ".": {
      "import": {
        "types": "./dist/index.d.ts",
        "default": "./dist/index.mjs"
      },
      "require": {
        "types": "./dist/index.d.ts",
        "default": "./dist/index.js"
      }
    }
  }
}
```

The `exports` map ensures that bundlers and runtimes use the correct format. Node.js resolves `import` statements to the ESM build and `require()` calls to the CJS build. TypeScript resolves the declaration file regardless of format.

### Build Order

Turborepo manages build order automatically. `turbo.json` declares:

```jsonc
{
  "tasks": {
    "build": {
      "dependsOn": ["^build"],  // Build dependencies first
      "outputs": ["dist/**"],
      "cache": true
    }
  }
}
```

This means the build order is:

1. `@cognikit/core` (no dependencies)
2. `@cognikit/runtime`, `@cognikit/devtools`, `@cognikit/observability` (depend on `core`)
3. `@cognikit/chat`, `@cognikit/completion`, `@cognikit/thread` (depend on `runtime`)
4. `@cognikit/react` (depends on feature packages)

### Caching

Turborepo caches build outputs. If the source files, dependencies, and environment haven't changed, the build is skipped and the cached `dist/` is restored. In CI, cache hits reduce build time from minutes to seconds.

---

## Testing Strategy

### Test Levels

| Level | Tool | Scope | Location |
|---|---|---|---|
| **Unit** | Vitest | Individual functions, hooks, utilities | `packages/*/tests/` (co-located mirror) |
| **Integration** | Vitest + MSW | Cross-package interactions, API mocking | `packages/*/tests/` |
| **Component** | Vitest + React Testing Library | Headless component rendering, hook integration | `packages/react/tests/components/` |
| **Type-Level** | Vitest + `expect-type` | TypeScript type correctness (no runtime needed) | `packages/*/tests/*.test-d.ts` |
| **End-to-End** | Playwright | Full browser scenarios, streaming, real APIs | `e2e/` (separate directory, or within examples) |

### Unit Tests

Unit tests are the foundation. Every exported function, class, and hook must have unit tests covering:

- **Happy path.** The expected usage produces the expected result.
- **Edge cases.** Empty input, null/undefined, boundary values, large input.
- **Error states.** Network failures, malformed data, timeout.
- **Cleanup.** Resources are released, subscriptions are unsubscribed, timers are cleared.

Unit tests are fast (< 10ms per test), deterministic, and run on every `git push` via CI.

### Integration Tests

Integration tests verify that packages work together correctly. For example, a test in `packages/react/tests/` might:

1. Create a mock SSE stream using MSW (Mock Service Worker).
2. Call `useChat()` (React hook) from `@cognikit/react`.
3. Assert that the underlying `ChatManager` (from `@cognikit/chat`) receives the parsed messages.
4. Assert that the UI re-renders with the new messages.

Integration tests use MSW to intercept HTTP requests at the network level, providing realistic stream simulation without requiring a live server.

### Type-Level Tests

TypeScript types are first-class citizens. We use `expect-type` to assert that types are correct at compile time:

```typescript
// packages/chat/tests/types.test-d.ts
import { expectTypeOf } from 'expect-type';
import type { UseChatReturn, ChatMessage } from '../src/types';

// Assert return type structure
expectTypeOf<UseChatReturn>().toHaveProperty('messages');
expectTypeOf<UseChatReturn>().toHaveProperty('input');
expectTypeOf<UseChatReturn>().toHaveProperty('handleSubmit');

// Assert generics propagate correctly
type Message = ChatMessage<{ metadata: { source: string } }>;
expectTypeOf<Message['metadata']>().toEqualTypeOf<{ source: string }>();
```

Type-level tests catch regressions in type inference, generics, and conditional types — things that runtime tests cannot verify.

### End-to-End Tests (Playwright)

E2E tests run in real browsers and verify complete user flows:

- Opening a chat application, typing a message, and receiving a streamed response.
- Tool call invocation and rendering.
- Error recovery (network disconnection and reconnection).
- Accessibility (screen reader navigation, keyboard interaction).

E2E tests are run on a schedule (nightly) and on demand for release candidates. They are not run on every PR because they are slower and more resource-intensive.

### Test Configuration

Tests are configured via `vitest.workspace.ts` at the root:

```typescript
// vitest.workspace.ts
import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  'packages/*',
  'apps/*',
]);
```

Each package can override the Vitest configuration in its own `vitest.config.ts`. The root provides sensible defaults via `tooling/vitest/base.config.ts`:

```typescript
// tooling/vitest/base.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test-d.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/index.ts', 'src/**/__internal__/**'],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
      },
    },
  },
});
```

---

## How Packages Interact

### Layer 0 → Layer 1: Core to Runtime

The `@cognikit/core` package defines interfaces and abstract classes. The `@cognikit/runtime` package implements them.

```typescript
// packages/core/src/stream.ts
export interface StreamChunk<T = unknown> {
  id: string;
  data: T;
  timestamp: number;
  done: boolean;
}

export interface StreamReader<T = unknown> {
  read(): AsyncIterableIterator<StreamChunk<T>>;
  cancel(): void;
}

// packages/runtime/src/stream-consumer.ts
import { StreamReader, StreamChunk } from '@cognikit/core';

export class SSEReader implements StreamReader {
  constructor(private url: string, private options?: RequestInit) {}

  async *read(): AsyncIterableIterator<StreamChunk> {
    const response = await fetch(this.url, this.options);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      yield { id: crypto.randomUUID(), data: text, timestamp: Date.now(), done: false };
    }
    yield { id: crypto.randomUUID(), data: null, timestamp: Date.now(), done: true };
  }

  cancel(): void { /* abort fetch */ }
}
```

### Layer 1 → Layer 2: Runtime to Feature Packages

Feature packages consume the runtime's stream reader and state synchronization to build domain-specific abstractions.

```typescript
// packages/chat/src/chat-manager.ts
import { SSEReader } from '@cognikit/runtime';
import { observable, type Observable } from '@cognikit/core';

export class ChatManager {
  private messages = observable<ChatMessage[]>([]);

  constructor(private api: string) {}

  async sendMessage(content: string): Promise<void> {
    this.messages.set([...this.messages.get(), { role: 'user', content }]);

    const reader = new SSEReader(this.api, {
      method: 'POST',
      body: JSON.stringify({ messages: this.messages.get() }),
    });

    for await (const chunk of reader.read()) {
      if (!chunk.done) {
        const last = this.messages.get().at(-1)!;
        last.content += chunk.data;
        this.messages.set([...this.messages.get()]);
      }
    }
  }

  getMessages(): Observable<ChatMessage[]> {
    return this.messages;
  }
}
```

### Layer 2 → Layer 3: Feature Packages to React

The React package wraps the framework-agnostic `ChatManager` in a React hook using `useSyncExternalStore`:

```typescript
// packages/react/src/hooks/use-chat.ts
import { useSyncExternalStore, useCallback, useRef } from 'react';
import { ChatManager, type ChatMessage } from '@cognikit/chat';

interface UseChatOptions {
  api: string;
  initialMessages?: ChatMessage[];
}

export function useChat({ api, initialMessages = [] }: UseChatOptions) {
  const managerRef = useRef<ChatManager>();

  if (!managerRef.current) {
    managerRef.current = new ChatManager(api);
    if (initialMessages.length > 0) {
      // Initialize with provided messages
    }
  }

  const manager = managerRef.current!;

  const messages = useSyncExternalStore(
    useCallback((cb) => manager.getMessages().subscribe(cb), [manager]),
    () => manager.getMessages().get(),
  );

  const send = useCallback(
    (content: string) => manager.sendMessage(content),
    [manager],
  );

  return { messages, send };
}
```

This pattern demonstrates the core architectural principle: **the AI logic lives in the framework-agnostic packages**. The React package is a thin adaptation layer — it subscribes to observable state and provides it to React components via hooks.

### Headless Components (Optional Convenience)

Headless components are built on top of hooks, providing semantic DOM structure without styles:

```typescript
// packages/react/src/components/chat.tsx
import { createContext, useContext, type ReactNode } from 'react';
import { useChat, type UseChatReturn } from '../hooks/use-chat';

const ChatContext = createContext<UseChatReturn | null>(null);

function Root({ api, children }: { api: string; children: ReactNode }) {
  const chat = useChat({ api });
  return <ChatContext.Provider value={chat}>{children}</ChatContext.Provider>;
}

function MessageList({ children }: { children: (msg: ChatMessage) => ReactNode }) {
  const { messages } = useContext(ChatContext)!;
  return (
    <div role="log" aria-label="Chat messages" aria-live="polite">
      {messages.map((msg) => (
        <div key={msg.id}>{children(msg)}</div>
      ))}
    </div>
  );
}

function Input() {
  const { send } = useContext(ChatContext)!;
  return (
    <input
      type="text"
      aria-label="Type a message"
      onKeyDown={(e) => {
        if (e.key === 'Enter') { send(e.currentTarget.value); e.currentTarget.value = ''; }
      }}
    />
  );
}

export const Chat = { Root, MessageList, Input };
```

### Devtools and Observability Integration

Devtools and observability packages inject themselves into the core event system without modifying existing packages:

```typescript
// packages/devtools/src/inspector.ts
import { eventBus } from '@cognikit/core';

eventBus.on('chat:message:sent', (payload) => {
  console.log('[DevTools] Message sent:', payload);
});

eventBus.on('stream:chunk:received', (payload) => {
  console.log('[DevTools] Chunk received:', payload);
});
```

The `eventBus` is a global singleton defined in `@cognikit/core`. Any package can emit or listen to events, enabling a plugin-like architecture without tight coupling.

---

## Module Resolution Strategy

### TypeScript Configuration

The root `tsconfig.base.json` provides shared compiler options:

```jsonc
{
  "compilerOptions": {
    // Module resolution
    "module": "ESNext",
    "moduleResolution": "bundler",
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],

    // Strictness
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": false,
    "noUnusedLocals": true,
    "noUnusedParameters": true,

    // Output
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "outDir": "${configDir}/dist",
    "rootDir": "${configDir}/src",

    // Interop
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,

    // Project references
    "composite": true,
    "incremental": true
  }
}
```

Key decisions:

- **`moduleResolution: "bundler"`** — This modern resolution mode (TypeScript 5.0+) understands `package.json` `exports` maps and resolves ESM/CJS entry points correctly. It's the recommended mode for library packages consumed by bundlers (Vite, Webpack, Turbopack).
- **`verbatimModuleSyntax: true`** — Prevents type-only imports from being elided in a way that changes runtime behavior. Aligns with ESM semantics.
- **`composite: true`** — Enables TypeScript project references for incremental builds across packages.

### ESM-First

We are an **ESM-first** project. The `type` field in every `package.json` is `"module"`. CJS is generated for backward compatibility, but internal development and consumption should always use ESM.

This means:

- Use `import`/`export` syntax everywhere.
- Use `.js` extensions in relative imports (as required by ESM spec): `import { foo } from './utils.js'` — TypeScript resolves this to `./utils.ts` at compile time.
- Avoid `require()`, `module.exports`, and `__dirname` in all new code.

---

## Bundle Strategy

### Dual Output

Every published package ships both ESM and CJS:

```
dist/
├── index.js       # CJS (for legacy Node.js consumers)
├── index.mjs      # ESM (for modern bundlers and Node.js)
└── index.d.ts     # TypeScript declarations
```

The `.mjs` extension is used for ESM to ensure unambiguous resolution in Node.js, even when the consumer's `package.json` has `"type": "commonjs"`.

### Tree Shaking

We design for optimal tree shaking at multiple levels:

1. **Package level.** Consumers only install the packages they import from. `@cognikit/chat` does not pull in `@cognikit/completion`.
2. **Barrel export level.** The `index.ts` file only re-exports public symbols. Internal modules are not exported and cannot be imported by consumers.
3. **Bundler level.** esbuild/tsup marks all exports with `/*#__PURE__*/` annotations where applicable. Side-effect-free modules are declared in `package.json` `sideEffects: false`.

### Size Budgets

We enforce bundle size budgets via [`@size-limit/preset-small-lib`](https://github.com/ai/size-limit):

| Package | ESM Size Limit | CJS Size Limit |
|---|---|---|
| `@cognikit/core` | < 5 KB | < 6 KB |
| `@cognikit/runtime` | < 10 KB | < 12 KB |
| `@cognikit/chat` | < 8 KB | < 10 KB |
| `@cognikit/completion` | < 6 KB | < 8 KB |
| `@cognikit/thread` | < 8 KB | < 10 KB |
| `@cognikit/react` | < 15 KB | < 18 KB |
| `@cognikit/devtools` | < 20 KB | < 24 KB |
| `@cognikit/observability` | < 12 KB | < 14 KB |

These budgets are enforced in CI. A PR that exceeds the budget cannot be merged without explicit approval and justification.

### External Dependencies

Framework packages (`@cognikit/react`) mark `react` and `react-dom` as external. They are never bundled into the output — the consumer provides them. This avoids duplicate React instances and reduces bundle size.

All `@cognikit/*` workspace dependencies are also marked as external. Each package bundles only its own source code.

---

## Configuration Philosophy

### Single Root Config, Per-Package Overrides

We follow a **convention over configuration** approach:

1. **Root-level configuration** provides sensible defaults for all packages: `tsconfig.base.json`, `eslint.config.mjs`, `vitest` base config, `turbo.json`.
2. **Per-package overrides** extend or override the root config only when necessary. Most packages have a simple `tsconfig.json` that extends the base:

```jsonc
// packages/chat/tsconfig.json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src"],
  "references": [
    { "path": "../runtime" }
  ]
}
```

### Why Not Per-Package Config Proliferation?

Some monorepo tools (notably Nx) encourage per-package configuration files (`project.json`, per-package ESLint configs, per-package Turbo tasks). We deliberately avoid this for two reasons:

1. **Consistency.** If every package inherits from the root, all packages are consistent. Per-package configs allow drift.
2. **Cognitive load.** A contributor should not need to read 10 configuration files to understand how the project is built. One root config, plus a minimal per-package override, is the sweet spot.

### Tooling Configuration Map

| Tool | Root Config | Per-Package Override |
|---|---|---|
| TypeScript | `tsconfig.base.json` | `packages/*/tsconfig.json` (extends base) |
| ESLint | `eslint.config.mjs` | `packages/*/eslint.config.mjs` (rarely needed) |
| Vitest | `vitest.workspace.ts` + `tooling/vitest/base.config.ts` | `packages/*/vitest.config.ts` (for env-specific settings) |
| Turborepo | `turbo.json` | None (pipeline is global) |
| Prettier | `tooling/prettier/index.mjs` | None (formatting is global) |
| Changesets | `.changeset/config.json` | None (versioning strategy is global) |

---

## Future Directions

The architecture is designed to accommodate future growth. These are areas we anticipate evolving, not commitments we are making today.

### WebSocket and Bidirectional Streaming

The current runtime supports unidirectional SSE streams. The `StreamReader` interface in `@cognikit/core` is designed to accommodate bidirectional protocols. A future `@cognikit/runtime` could add `WebSocketReader` and `WebTransportReader` implementations without changing the feature packages or React bindings.

### Edge Runtime Support

`@cognikit/core` and `@cognikit/runtime` are already designed to work in edge runtimes (Cloudflare Workers, Vercel Edge, Deno Deploy) because they use only Web Standard APIs (`fetch`, `ReadableStream`, `TextDecoder`). As edge AI inference becomes more common, we may add an `@cognikit/edge` package with edge-specific optimizations.

### React Server Components (RSC) Integration

React Server Components offer a new paradigm for data fetching. A future `@cognikit/react` version may export Server Component-compatible primitives that stream AI responses directly into the server-rendered HTML, with client-side hydration for interactivity.

### Additional Framework Bindings

The layered architecture makes adding new framework bindings mechanical:

- `@cognikit/vue` — Vue 3 composables wrapping the same feature packages.
- `@cognikit/svelte` — Svelte 5 runes/stores wrapping the same feature packages.
- `@cognikit/solid` — SolidJS signals and primitives.

Each binding is approximately 500-1000 lines of glue code, plus tests and documentation.

### Plugin Marketplace

The event bus in `@cognikit/core` and the devtools/observability packages establish a plugin-like architecture. In the future, we may formalize a plugin API that allows third-party developers to build extensions (custom stream readers, custom message processors, custom rendering components) that integrate with CogniKit.

### WASM-Accelerated Processing

For performance-critical path (stream parsing, token counting), a future `@cognikit/core` may offload work to WebAssembly modules. The `StreamReader` interface is designed to abstract away the underlying implementation, making such a transition transparent to consumers.

---

## References

- [ADR 0001: Use Turborepo](./adr/0001-use-turborepo.md)
- [ADR 0002: Use pnpm](./adr/0002-use-pnpm.md)
- [ADR 0003: Package Boundaries](./adr/0003-package-boundaries.md)
- [ADR 0004: Release Strategy](./adr/0004-release-strategy.md)
- [ADR 0005: Versioning Strategy](./adr/0005-versioning-strategy.md)
- [ADR 0006: API Design Philosophy](./adr/0006-api-design-philosophy.md)
- [ADR 0007: Folder Structure](./adr/0007-folder-structure.md)

---

*Last updated: 2025-07-19*
