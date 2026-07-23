---
"@cognikit/core": minor
---

Fixes several real-world streaming scenarios that were silently broken or dropped:

- **Parallel tool calls** are now decoded correctly for OpenAI and Gemini — previously only the first concurrent tool call in an event was read (`delta.tool_calls[0]` / first `functionCall` part), silently dropping any others.
- **Multiple completion choices/candidates** (`n > 1`) are now decoded for OpenAI and Gemini — previously only `choices[0]`/`candidates[0]` was ever processed.
- **Anthropic tool-call correlation is fixed.** `content_block_start`'s tool-call chunk and `content_block_delta`'s tool-call-delta chunks now share a `providerIndex` that lets consumers correctly correlate a tool call's incremental arguments back to its id — previously they used different, uncorrelated identifiers (`block.id` vs. the block `index`) and could never be matched up.
- **Recognized-but-uninteresting stream events no longer produce spurious errors.** Keepalives, pings, and block-stop markers from a recognized provider format used to fall through to an `UNKNOWN_FORMAT` error chunk; they're now correctly treated as "recognized, nothing to emit."

### Breaking Changes

- The exported `StreamDecoder` type (`(event) => StreamChunk | null`) is now `(event) => StreamChunk[] | null`. Custom decoders written against the old signature need updating.
- `TextDeltaChunk`, `ToolCallChunk`, `ToolCallDeltaChunk`, and `FinishChunk` gained new optional fields (`index`, `providerIndex`) — additive, but flagged since they widen these public types.
- A CogniKit-native stream event with an unrecognized `type` string is now silently ignored (forward-compatible) instead of producing an `UNKNOWN_FORMAT` error chunk.

### Known limitation

`runChat()` and `chatMachine` accumulate text regardless of a chunk's `index`, so they remain single-response conveniences — not safe for `n > 1`. Consumers needing multiple candidates should use `streamChat()` directly and group its `index`-tagged chunks themselves.
