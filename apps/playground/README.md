# CogniKit Playground

A small chat page built on `useChat` (`@cognikit/core/react`) for trying CogniKit by hand against the [reference backend](../reference-backend). A small middleware shows every chunk it receives.

## Run

From the repo root:

```bash
pnpm playground:dev
```

This starts the reference backend on port 8787 and the playground on [http://localhost:3002](http://localhost:3002); Vite proxies `/api` to the backend. The playground uses core's source directly, so changes to `packages/core/src` show up on reload.

## Scenarios

Pick one from the dropdown before sending:

| Scenario | What to check |
|---|---|
| `echo` | Text streams in, including unicode; token usage shows |
| `tools` | A `get_weather` call. With "Run tools automatically" on, `onToolCall` answers it and the chat continues; off, an Approve button calls `addToolResult` |
| `reasoning` | Reasoning (marked signed) shown before the answer |
| `slow` | Press Stop mid-reply: status becomes `aborted` and the backend closes the stream |
| `flaky` | First attempt gets 503; a `retry` metadata chunk appears, then the reply |
| `keepalive` | A pause covered by keep-alive comments — no timeout |
| `stall` | The backend goes silent; after 3 s the request ends with a timeout error |
| `error` | Partial reply, then the backend's error |
| `invalid` | An off-spec chunk is reported as `INVALID_CHUNK` |

## Voice

The **Voice** tab (`http://localhost:3002/#voice`) runs `useVoice` against the reference backend's scripted voice agent (`ws://…/api/voice`, see [voice.ts](../reference-backend/src/voice.ts)). It walks a three-question "survey": the page owns which question is on screen, tells the agent in `onReady`, and saves answers when the agent calls the `submit_answer` tool.

The scripted agent has no speech recognition or synthesis: it plays a soft beeping tone while "speaking", notices when you speak by loudness, and understands typed text:

| Type | What to check |
|---|---|
| `answer 4` | A `tool-call`: the answer shows on screen, the page moves on, the agent reads the next question |
| `long` | A long reply: tap to talk (or speak, hands-free) over it — `interrupt` stops the audio |
| `drop` | The socket closes without `end`: status `reconnecting`, then `connected`; `onReady` re-sends the question on screen |
| `bye` | The agent says goodbye and sends `end`: no reconnect; "Continue by voice" starts a new call |

Scenarios: `flaky` (first connection drops before `ready`), `refuse` (every connection closed with 4001; gives up after 3 tries), `silent` (never `ready`; times out). Mic modes: tap to talk, hands-free, or off (type only).
