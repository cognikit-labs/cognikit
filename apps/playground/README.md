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
