---
"@cognikit/core": minor
---

Fixes eight bugs found by running the built package against realistic provider streams.

- **Tool calls in `runChat()`.** `ChatResponse.message.toolCalls` was always `undefined`; tool calls are now assembled from `tool-call` and `tool-call-delta` chunks. A call that received no arguments gets `"{}"`.
- **OpenAI finish reason.** The `[DONE]` sentinel produced a second `finish` chunk with `'stop'`, which overwrote the real reason (e.g. `'tool-calls'`) and wiped usage. It is now dropped when a finish was already seen.
- **OpenAI `include_usage`.** The usage-only final event is now a `metadata` chunk tagged `event: 'usage'` (the convention the Gemini adapter already used), and `runChat()`/`chatMachine` read usage from it.
- **Anthropic tool arguments.** `content_block_start` emitted `"{}"` as the initial arguments, so joining it with the `input_json_delta`s gave invalid JSON (`{}{"city":"Paris"}`). It now starts empty when streaming.
- **Anthropic usage.** Input tokens from `message_start` are merged into the finish chunk's usage, which previously reported `promptTokens: 0`.
- **Gemini text.** Text and function calls in the same event as `finishReason` were dropped, which lost the last piece of every streamed reply and all text from `stream: false` responses. A `STOP` after a function call now maps to `'tool-calls'`.
- **No retry after output.** A connection that dropped mid-stream was retried from the start, so consumers got duplicated text. Retries now only happen before any non-metadata chunk was delivered; afterwards the stream ends with an `error` chunk, `code: 'STREAM_INTERRUPTED'`.
- **`chatMachine` multi-turn.** `done` and `aborted` were top-level final states, which stopped the actor, so `RESET` and further `SEND`s were ignored. The machine now supports a whole conversation: `SEND` works from `done`/`error`/`aborted`, `DONE` appends the assistant reply to `messages`, and `RETRY` clears the partial response.
- **Stream cleanup.** `parseSSEStream()` added one `abort` listener per network read (never removed) and only released the reader on early exit, leaving the connection streaming. It now uses one listener per stream, removes it, and cancels the body when iteration stops early.
- IDs no longer require `crypto.randomUUID()`, which is unavailable on plain-HTTP pages.

### Breaking Changes

- Mid-stream failures after output are no longer retried; they produce a `STREAM_INTERRUPTED` error chunk (and `runChat()` rejects).
- `ChatMachineContext` gained `toolCalls` and `reasoning`. `chatMachine` no longer reaches a final status, and `DONE` now appends the assistant reply to `context.messages`.
- `readStreamChunks()` no longer yields the redundant `[DONE]` finish after a real finish, and Anthropic `tool-call` chunks from a stream carry `arguments: ''` instead of `'{}'`.
