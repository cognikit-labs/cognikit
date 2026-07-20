# API Guidelines

This document defines the conventions for designing and implementing APIs across all `@cognikit` packages. Following these guidelines ensures consistency, predictability, and a cohesive developer experience throughout the ecosystem.

---

## Naming Conventions

### Hooks

All React hooks follow the `useXxx` naming pattern:

| Hook | Purpose |
| ---- | ------- |
| `useChat` | Manage a chat conversation (messages, input, streaming) |
| `useThread` | Manage a conversation thread (persistence, branching) |
| `useToolCall` | Handle client-side tool call execution and rendering |
| `useArtifact` | Manage generative artifact state |
| `useVoice` | Control speech-to-text and text-to-speech |
| `useCompletion` | Simple text completion (non-chat) |

Hooks that return derived or scoped data use a qualifier:
- `useChatMessage(id)` — access a specific message
- `useThreadList()` — list all threads
- `useToolCallState(id)` — state of a specific tool call

### Components

Components use `PascalCase` and describe what they render:

| Component | Purpose |
| --------- | ------- |
| `ChatMessages` | Renders a list of chat messages |
| `ChatMessage` | Renders a single chat message |
| `ChatInput` | Text input for composing messages |
| `ChatProvider` | Context provider for chat state |
| `ArtifactCard` | Renders an artifact preview card |
| `ArtifactViewer` | Full-screen artifact viewer |
| `ToolCallRenderer` | Renders tool call status and output |
| `VoiceRecorder` | Voice recording button and status |
| `StreamingText` | Animated streaming text display |

### Contexts

Context identifiers follow the pattern `<Name>Context` + `use<Name>Context`:

```tsx
// Definition
const ChatContext = createContext<ChatContextValue | null>(null);

// Hook
function useChatContext(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChatContext must be used within a ChatProvider");
  return ctx;
}

// Provider component
function ChatProvider(props: ChatProviderProps): JSX.Element;
```

### Event Handlers

Event handler props use the `onXxx` convention:

| Event | Type |
| ----- | ---- |
| `onMessage` | `(message: Message) => void` |
| `onError` | `(error: CogniKitError) => void` |
| `onFinish` | `(result: CompletionResult) => void` |
| `onToolCall` | `(toolCall: ToolCall) => void` |
| `onAbort` | `() => void` |
| `onStreamStart` | `() => void` |
| `onStreamChunk` | `(chunk: StreamChunk) => void` |

### Types

Types and interfaces use `PascalCase`. We **do not** prefix interfaces with `I`:

```typescript
// ✅ Correct
interface Message { ... }
type ChatState = "idle" | "streaming" | "error";
interface ToolCallParams { ... }

// ❌ Incorrect
interface IMessage { ... }
type chatState = ...;
interface IToolCallParams { ... }
```

Type parameter names are descriptive:
```typescript
// ✅ Correct
function useChat<TMessages extends Message[]>(...)

// ❌ Incorrect
function useChat<T>(...)
```

---

## Props Conventions

### `className` and `style` on Every Component

Every visual component accepts `className` and `style` for styling flexibility:

```typescript
interface ChatMessagesProps {
  /** CSS class name */
  className?: string;
  /** Inline styles */
  style?: CSSProperties;
  // ... other props
}
```

### Ref Forwarding

Components that wrap a DOM element forward their ref:

```tsx
const ChatInput = forwardRef<HTMLTextAreaElement, ChatInputProps>(
  (props, ref) => {
    return <textarea ref={ref} {...props} />;
  }
);
ChatInput.displayName = "ChatInput";
```

### The `asChild` Pattern

Components that may need to render as a different element support the `asChild` prop:

```typescript
interface ChatMessageProps {
  /** Render children as the element, merging props and behavior */
  asChild?: boolean;
  children?: React.ReactNode;
  // ... other props
}
```

When `asChild` is `true`, the component merges its behavior onto the single child element instead of rendering its own wrapper:

```tsx
// Renders a <div> by default
<ChatMessage>Hello</ChatMessage>

// Renders a <li> instead, merging ChatMessage behavior
<ChatMessage asChild>
  <li>Hello</li>
</ChatMessage>
```

---

## Export Conventions

### Barrel Exports

Each package has a main barrel export at its root entry point:

```typescript
// packages/react/src/index.ts
export { useChat } from "./hooks/use-chat";
export { useThread } from "./hooks/use-thread";
export { ChatMessages } from "./components/chat-messages";
export { ChatInput } from "./components/chat-input";
```

### Named Exports Only

We use **named exports exclusively**. No default exports:

```typescript
// ✅ Correct
export function useChat() { ... }
export const ChatMessages = ...;

// ❌ Incorrect
export default function useChat() { ... }
```

### Type Exports

Types are exported explicitly with the `export type` keyword or inline type exports:

```typescript
export type { Message, ToolCall, StreamChunk } from "./types";

// Or inline:
export interface ChatOptions { ... }
```

Use `import type` for type-only imports throughout the codebase.

### Subpath Exports

Packages define subpath exports for fine-grained importing:

```json
{
  "exports": {
    ".": "./dist/index.js",
    "./chat": "./dist/chat/index.js",
    "./voice": "./dist/voice/index.js",
    "./artifacts": "./dist/artifacts/index.js",
    "./devtools": "./dist/devtools/index.js",
    "./types": "./dist/types/index.js"
  }
}
```

Usage:
```typescript
import { useChat } from "@cognikit/react/chat";
import { useVoice } from "@cognikit/react/voice";
import type { Message } from "@cognikit/core/types";
```

---

## Deprecation Policy

### Marking as Deprecated

Use the `@deprecated` JSDoc tag with a clear migration path:

```typescript
/**
 * @deprecated Use `useChat` instead. `useConversation` will be removed in v1.2.0.
 * @see {@link useChat}
 */
export function useConversation() {
  // ...
}
```

### Runtime Warnings

Deprecated APIs emit a console warning on first use in development:

```typescript
let warned = false;

export function useConversation() {
  if (process.env.NODE_ENV === "development" && !warned) {
    warned = true;
    console.warn(
      "[@cognikit/react] `useConversation` is deprecated. Use `useChat` instead. " +
      "This API will be removed in v1.2.0. See https://cognikit.dev/migration"
    );
  }
  // ... forward to new API
}
```

### Deprecation Timeline

| Change Type | Deprecation Period | Removal Window |
| ----------- | ------------------ | -------------- |
| Minor API (single function/type) | 1 minor version | Removed in next minor |
| Major API (entire module/pattern) | 2 minor versions | Removed in next major |
| Renamed package | 3 minor versions | Removed in next major |

---

## Breaking Change Policy

### When to Make Breaking Changes

Breaking changes are allowed **only in major version bumps** and must be:
- Justified by significant improvements to DX, bundle size, or correctness
- Accompanied by a `MIGRATION.md` guide
- Announced in the release notes with before/after examples

### Required Artifacts

Every breaking change PR must include:

1. **`MIGRATION.md`** in the package root:
   ```markdown
   # Migration Guide: @cognikit/react v0.4 → v0.5
   
   ## `useConversation` renamed to `useChat`
   
   ### Before
   ```ts
   import { useConversation } from "@cognikit/react";
   const chat = useConversation({ api: "/api/chat" });
   ```
   
   ### After
   ```ts
   import { useChat } from "@cognikit/react";
   const chat = useChat({ api: "/api/chat" });
   ```
   ```

2. **Codemod** (when feasible): for mechanical changes, provide a jscodeshift codemod script

3. **Changeset** marked as `major`

---

## Version Compatibility Matrix

| @cognikit/core | @cognikit/react | Node.js | React |
| ------------ | ------------- | ------- | ----- |
| 0.1.x | 0.1.x | 18+ | 18.2+ |
| 0.2.x | 0.2.x | 18+ | 18.2+ |
| 1.0.x | 1.0.x | 20+ | 18.2+, 19+ |

Each React package version is pinned to a compatible core version via peer dependency ranges.

---

## Error Handling Conventions

### Custom Error Class

All errors thrown by CogniKit extend a shared base class:

```typescript
export class CogniKitError extends Error {
  constructor(
    message: string,
    public readonly code: CogniKitErrorCode,
    public readonly status?: number,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = "CogniKitError";
  }
}

export type CogniKitErrorCode =
  | "STREAM_PARSE_ERROR"
  | "ABORT_ERROR"
  | "NETWORK_ERROR"
  | "INVALID_MESSAGE"
  | "TOOL_CALL_ERROR"
  | "CONFIGURATION_ERROR";
```

### Error Propagation

- **Hooks**: Errors are returned in the hook's return value (`error` property), not thrown
- **Functions**: Errors are thrown for synchronous operations, returned via `Result` types for async operations
- **Components**: Errors are surfaced through error boundaries and `onError` callbacks

### Error Messages

Error messages follow a consistent format:

```
[@cognikit/<package>] <operation> failed: <reason>. <remediation>.
```

Example:
```
[@cognikit/react] useChat streaming failed: received malformed SSE data at line 42. 
Ensure your API endpoint emits valid SSE events. See https://cognikit.dev/docs/streaming
```

---

## Async Patterns

### Streaming

Streaming operations return an `AsyncIterable` that can be consumed incrementally:

```typescript
interface StreamController<T> {
  /** Async iterable of stream chunks */
  stream: AsyncIterable<T>;
  /** Abort the stream */
  abort: () => void;
  /** Promise that resolves when the stream completes */
  done: Promise<void>;
}
```

### Cancellation

All async operations accept an optional `AbortSignal`:

```typescript
interface ChatOptions {
  api: string;
  signal?: AbortSignal;
  // ...
}
```

### Loading States

Hooks expose granular loading states:

```typescript
interface UseChatReturn {
  /** True while any request is in flight */
  isLoading: boolean;
  /** True while the first byte hasn't arrived */
  isConnecting: boolean;
  /** True while streaming content */
  isStreaming: boolean;
  /** True if the last request was aborted */
  isAborted: boolean;
}
```

---

## Documentation Requirements

### JSDoc on Every Exported Symbol

Every exported function, class, type, interface, and component must have a JSDoc comment:

```typescript
/**
 * Manages a chat conversation with an AI model endpoint.
 *
 * @typeParam TMessages - The type of messages in the conversation (default: `Message[]`)
 * @param options - Configuration options for the chat
 * @param options.api - The API endpoint URL for the chat model
 * @param options.initialMessages - Optional initial messages to populate the conversation
 * @param options.onError - Optional callback invoked when an error occurs during streaming
 * @returns An object containing chat state and control methods
 *
 * @example
 * ```tsx
 * const { messages, send, isLoading } = useChat({ api: "/api/chat" });
 * ```
 */
export function useChat(options: UseChatOptions): UseChatReturn {
  // ...
}
```

### Required JSDoc Tags

| Tag | Required For |
| --- | ------------ |
| `@param` | Every function parameter |
| `@returns` | Every function that returns a value |
| `@typeParam` | Every generic type parameter |
| `@example` | Complex APIs (hooks, context providers, main components) |
| `@deprecated` | Deprecated APIs (must include migration path) |
| `@see` | APIs that relate to or supersede another API |
| `@throws` | Functions that may throw errors |
| `@remarks` | Non-obvious behavior, gotchas, or important notes |

### Markdown Documentation

In addition to JSDoc, every package must have:
- A `README.md` with installation, quick start, and API overview
- API reference pages in the `/docs/api/` directory
- Migration guides for any breaking changes (`MIGRATION.md`)

---

**Last Updated**: July 2026
