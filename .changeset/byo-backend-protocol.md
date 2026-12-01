---
"@cognikit/core": minor
---

CogniKit now speaks one protocol, for apps that bring their own backend. The frontend no longer decodes OpenAI, Anthropic or Gemini streams: your backend (any language) runs the model and streams `data: {JSON chunk}` events in the CogniKit protocol, documented with Node and Python examples in `docs/protocol.md`.

- **Validated responses.** Chunks missing a required field become an `error` chunk with code `INVALID_CHUNK` and a message naming the field, instead of being passed through as `undefined`. `data: [DONE]` lines and unknown chunk types are ignored. `finish` usage gets `totalTokens` computed when omitted.
- **Consistent request body.** All keys are camelCase, matching the response chunks, and each message now carries its `id` (plus `createdAt`, `annotations` when set).
- **`decodeResponse(body)`** is exported for decoding a non-streaming body.

### Breaking Changes

- Provider formats are no longer decoded. `decodeOpenAIChunk`, `decodeAnthropicChunk`, `decodeGeminiChunk`, `decodeCogniKitChunk` and the `StreamDecoder` type are removed; `decodeChunk` now decodes only the CogniKit protocol. A backend that relayed a provider's stream must convert it to CogniKit chunks (see `docs/protocol.md`).
- Request body keys changed from snake_case to camelCase: `max_tokens` → `maxTokens`, `top_p` → `topP`, `presence_penalty` → `presencePenalty`, `frequency_penalty` → `frequencyPenalty`, `response_format` → `responseFormat`, `tool_choice` → `toolChoice`; in messages, `tool_calls` → `toolCalls` and `tool_results` → `toolResults` (each `{ toolCallId, toolName, result, error? }`; the `is_error` flag is gone — check for `error`).
- Non-streaming responses must use the CogniKit body `{ message, finishReason?, usage? }`.
- `providerIndex` is removed from `ToolCallChunk` and `ToolCallDeltaChunk`.
- The unused `Provider`, `StreamingOptions` and `StreamReader` types are removed.
