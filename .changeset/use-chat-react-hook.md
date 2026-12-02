---
"@cognikit/core": minor
---

Adds `useChat`, a React hook, at **`@cognikit/core/react`** — same package, no second install. React 18 or 19 is an optional peer dependency loaded only by this subpath; the main `@cognikit/core` entry stays framework-free.

```tsx
import { useChat } from '@cognikit/core/react';

const { messages, status, error, send, stop, retry } = useChat({ api: '/api/chat' });
```

- **State:** `messages` (including the reply while it streams, with a stable id), `status`, `error`, `usage`, `pendingToolCalls`.
- **Actions:** `send`, `stop` (keeps the partial reply), `retry` (after an error or stop, or to regenerate), `addToolResult`, `setMessages`, `reset`.
- **Tool calls:** `onToolCall` runs browser-side tools and continues the chat automatically (up to `maxSteps`, default 5); calls it leaves unanswered wait for `addToolResult`, e.g. for user approval.
- **Options:** everything `streamChat()` accepts, plus `initialMessages`, `onFinish`, `onError`. Options may change between renders; requests in flight are aborted on unmount; works with server-side rendering.

`chatMachine` gains a `SET_MESSAGES` event (replace the conversation without sending) and an optional `messageId` on `DONE` (the committed reply's id). Both are additive.
