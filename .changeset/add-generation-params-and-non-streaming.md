---
"@cognikit/core": minor
---

Adds several commonly-needed request capabilities that were previously unsupported:

- **Generation parameters**: `ChatOptions` gains `topP`, `stop`, `presencePenalty`, `frequencyPenalty`, `seed`, `responseFormat` (JSON mode / JSON Schema), and `toolChoice` — all forwarded to the outgoing request body. Previously there was no way to request structured/JSON output or force tool selection.
- **Tool execution errors are now forwarded to the model.** `ToolResult.error` (an `Error` instance) was silently dropped when serializing tool results, since `JSON.stringify(new Error(...))` is `{}`. The model now receives `{ is_error: true, error: { message, name } }`, so it has a chance to recover instead of seeing an empty/missing result.
- **Non-streaming mode.** `ChatOptions.stream = false` requests a plain JSON response instead of SSE. `streamChat()`/`runChat()` behave identically either way — a non-streaming response is decoded into the same `StreamChunk`s in one batch rather than incrementally, so no consumer code needs to branch on transport.

Also fixes a request-deduplication bug: `defaultDedupKey` didn't account for the new generation parameters, so two concurrent requests differing only in `seed`, `responseFormat`, `toolChoice`, etc. would have incorrectly deduped and one caller would have silently received the other's configuration.

### Breaking Changes

`RunChatOptions` now extends `StreamPipelineOptions` directly instead of re-declaring each field — behaviorally equivalent, but any code relying on `RunChatOptions`'s exact declared shape (e.g. via `keyof`) may see a different (a superset) type.
