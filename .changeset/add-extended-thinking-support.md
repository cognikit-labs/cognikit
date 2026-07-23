---
"@cognikit/core": minor
---

Adds support for Claude's extended thinking (reasoning) content, which was previously silently dropped entirely. A new `ReasoningDeltaChunk` (`type: 'reasoning-delta'`) is emitted for Anthropic's `thinking_delta`/`signature_delta` events and for OpenAI/DeepSeek-style `reasoning_content`, unifying reasoning representation across providers. `Message` gains a `reasoning` array; `runChat()` accumulates it into `ChatResponse.message.reasoning` (grouped by signature, so a multi-turn tool-use conversation with extended thinking can replay it verbatim); `chatMachine` gains a matching `reasoningBuffer` in its context.

### Breaking Changes

- OpenAI's `reasoning_content` previously produced a `metadata` chunk shaped `{ type: 'reasoning', text, index }`; it now produces a `reasoning-delta` chunk instead. Consumers reading that ad-hoc metadata shape need to switch to handling `StreamChunk`'s `reasoning-delta` variant.
- `StreamChunk` gained a new union member (`ReasoningDeltaChunk`) — any exhaustive `switch` over `StreamChunk.type` needs a new case, which is caught at compile time.
