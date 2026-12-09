---
"@cognikit/core": minor
---

Adds a **WebSocket transport**, for backends that already speak WebSocket. Point `api` at a `ws://` or `wss://` URL and everything else works as over HTTP: `useChat`, `runChat`, chunk validation, retries, timeouts, stop and tool calls.

```ts
useChat({ api: 'wss://api.example.com/chat' });
```

- Requests share one socket per URL, matched to replies by `requestId`; stop sends a `cancel` frame. The message format is in `docs/protocol.md` (section 5).
- `webSocketTransport({ url, protocols, WebSocket, encode, decode, idleTimeout })` configures it: a `url` function for fresh auth tokens (browsers can't send WebSocket headers), and `encode`/`decode` to adapt a socket API with its own message shapes.
- A close before any output is retried on a new connection; close codes `1003`, `1008` and `4000`–`4499` are not. A close after output ends the reply with `STREAM_INTERRUPTED`.
- New `transport` option on `streamChat`/`runChat`/`useChat`, with the `Transport` interface and `httpTransport` (the default, unchanged) exported for custom transports.

No breaking changes: HTTP behavior is unchanged.
