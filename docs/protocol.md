# CogniKit Protocol

How a frontend using `@cognikit/core` talks to **your backend**. Implement this in any language — Node, Python, Go, anything that can serve HTTP. No CogniKit server package is needed: a response is a stream of small JSON objects.

```
frontend (@cognikit/core)  ──POST JSON──►  your backend  ──►  any model, agent or tool
                           ◄──SSE chunks──
```

The request body and the chunks are the protocol. They travel over HTTP with Server-Sent Events (sections 1–4) or, if your backend already speaks WebSocket, over a WebSocket ([section 5](#5-websocket)) — the same JSON either way.

Building a **voice agent**? Its calls use a separate protocol, with audio: see [voice-protocol.md](./voice-protocol.md).

Your backend owns everything else: API keys, model choice, prompts, tools, auth, rate limits. The frontend never talks to a model provider.

## 1. Request

`POST` to the URL you pass as `api`, with these headers:

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `Accept` | `text/event-stream` (or `application/json` when `stream: false`) |
| anything from `headers` / middleware | e.g. `Authorization` |

Body (all keys camelCase; optional keys are omitted when unset):

| Field | Type | Notes |
|---|---|---|
| `messages` | `Message[]` | The whole conversation, oldest first. Always present. |
| `stream` | `boolean` | `true` unless the caller set `stream: false`. |
| `model` | `string` | Whatever the app passed; you decide what it means. |
| `system` | `string` | System prompt. |
| `tools` | `{ name, description, parameters }[]` | `parameters` is JSON Schema. |
| `toolChoice` | `'auto' \| 'none' \| 'required' \| { type: 'function', name }` | |
| `maxTokens`, `temperature`, `topP`, `stop`, `presencePenalty`, `frequencyPenalty`, `seed` | | Generation hints; honor or ignore. |
| `responseFormat` | `{ type: 'text' } \| { type: 'json_object' } \| { type: 'json_schema', schema }` | |

A `Message`:

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | Stable id, useful for persistence. |
| `role` | `'user' \| 'assistant' \| 'system' \| 'tool'` | |
| `content` | `string` or `ContentPart[]` | Parts: `{ type: 'text', text }`, `{ type: 'image', url? , data?, mimeType? }`, `{ type: 'file', url?, data?, mimeType?, filename? }` (`data` is base64). |
| `createdAt` | ISO 8601 string | Optional. |
| `toolCalls` | `ToolCall[]` | On assistant messages: calls the model made. |
| `toolResults` | `{ toolCallId, toolName, result, error?: { name, message } }[]` | On tool messages. |
| `reasoning` | `{ text, signature? }[]` | Reasoning you sent earlier; send it back to the model unchanged if it needs it. |
| `annotations`, `metadata` | | Passed through. |

Example:

```json
{
  "messages": [
    { "id": "m1", "role": "user", "content": "What's the weather in Paris?" }
  ],
  "stream": true,
  "tools": [
    {
      "name": "get_weather",
      "description": "Current weather for a city",
      "parameters": { "type": "object", "properties": { "city": { "type": "string" } } }
    }
  ]
}
```

## 2. Streaming response

Respond `200` with `Content-Type: text/event-stream`. Each event is one line `data: <chunk JSON>` followed by a blank line:

```
data: {"type":"text-delta","textDelta":"Hello"}

data: {"type":"text-delta","textDelta":" there!"}

data: {"type":"finish","finishReason":"stop"}

```

### Chunk types

| `type` | Required fields | Optional | Meaning |
|---|---|---|---|
| `text-delta` | `textDelta: string` | `index` | Append to the reply text. |
| `reasoning-delta` | `textDelta: string` | `signature`, `index` | Reasoning text, shown separately from the answer. A chunk with `signature` closes the current reasoning block. |
| `tool-call` | `toolCall: { id, function: { name } }` | `toolCall.function.arguments` (JSON string, default `""`), `index` | The model calls a tool. |
| `tool-call-delta` | `toolCallId: string`, `delta: string` | `index` | Append `delta` to that call's `arguments`. Send the `tool-call` first. |
| `tool-result` | `toolResult: { toolCallId }` | `toolName`, `result` | A tool your backend already ran, for the UI to show. |
| `error` | — | `error: string`, `code: string` | Something failed. Usually followed by the end of the stream. |
| `finish` | — | `finishReason`, `usage`, `index` | The reply is complete. |
| `metadata` | — | `metadata: object` | Anything else. `{ "event": "usage", "usage": {…} }` reports usage separately from `finish`. |

- `finishReason`: `stop` (default), `length`, `tool-calls`, `content-filter` or `error`. Send `tool-calls` when the turn ends with tool calls the client should handle.
- `usage`: `{ promptTokens, completionTokens, totalTokens? }`. `totalTokens` is computed if omitted.
- `index`: only for backends that stream several alternative replies at once. Omit it otherwise.

### Rules

1. Send `finish` last. If the stream ends without one, the client assumes `finishReason: "stop"` — unless the stream sent an `error` chunk, in which case it ends with that error.
2. A tool call's arguments may arrive whole in the `tool-call` chunk, as `tool-call-delta` pieces, or both — the client concatenates them. A call that never gets arguments is treated as `"{}"`.
3. The client ignores: `event:` names, `id:` fields, comment lines (`: keep-alive`), `data: [DONE]`, and chunk types it doesn't know. So you can add new types without breaking old clients.
4. The client reports as `error` chunks (never crashes): invalid JSON (`PARSE_ERROR`) and chunks missing a required field (`INVALID_CHUNK`, with a message naming the field). If you see these in the browser, your backend sent something off-spec.
5. Multi-line `data:` fields, `\r\n` line endings and chunks split anywhere across network packets are all handled.

### Tool-call example

```
data: {"type":"tool-call","toolCall":{"id":"call_1","type":"function","function":{"name":"get_weather","arguments":""}}}

data: {"type":"tool-call-delta","toolCallId":"call_1","delta":"{\"city\":"}

data: {"type":"tool-call-delta","toolCallId":"call_1","delta":"\"Paris\"}"}

data: {"type":"finish","finishReason":"tool-calls"}

```

The client's reply then has `toolCalls: [{ id: "call_1", function: { name: "get_weather", arguments: "{\"city\":\"Paris\"}" } }]`. To continue, the app runs the tool and sends a new request whose `messages` end with that assistant message and a `tool` message carrying `toolResults`.

## 3. Non-streaming response (`stream: false`)

Respond `200` with `Content-Type: application/json`:

```json
{
  "message": {
    "content": "It's 18°C in Paris.",
    "toolCalls": [],
    "reasoning": [{ "text": "…", "signature": "…" }]
  },
  "finishReason": "stop",
  "usage": { "promptTokens": 42, "completionTokens": 9 }
}
```

Only `message` is required. The client turns this into the same chunks a stream would produce.

## 4. Errors, retries and cancelling

| What happens | Client behavior |
|---|---|
| HTTP `4xx` (except `429`) | Not retried. Reported as an error. Use this for bad input or auth failures. |
| HTTP `429` or `5xx` | Retried with backoff (default 3 times). A `Retry-After` header (seconds or HTTP date) is honored. |
| Network failure before any output | Retried like `5xx`. |
| Failure after output was sent | Not retried — that would repeat text. Ends with an `error` chunk, code `STREAM_INTERRUPTED`. |
| No bytes for `timeout` ms (default 60 s) — before the response or between chunks | Treated like a network failure: retried before output (final code `TIMEOUT`), `STREAM_INTERRUPTED` after. Send `: keep-alive` comment lines during long pauses (e.g. a slow tool) to keep the connection alive. |
| `error` chunk you send | Passed to the app; `runChat()` rejects with its message. |
| User presses stop | The client closes the connection (also during a retry wait) and reports `ABORTED`. Stop generating when you detect the disconnect, to save cost. |

Error bodies for non-2xx responses can be any text; the first 200 characters appear in the client's error message.

## 5. WebSocket

For backends that already run on WebSocket. The frontend picks it when `api` starts with `ws://` or `wss://`:

```ts
useChat({ api: 'wss://api.example.com/chat' });
```

The messages are the same JSON as over HTTP, one per text frame, plus a `requestId` so several requests can share one socket:

```
client → {"type":"request","requestId":"r1","messages":[…],"stream":true}
server → {"requestId":"r1","type":"text-delta","textDelta":"Hello"}
server → {"requestId":"r1","type":"finish","finishReason":"stop"}
client → {"type":"cancel","requestId":"r1"}          (only if the user presses stop)
```

| Rule | Details |
|---|---|
| Request | `{"type":"request","requestId", …}` with every field of the [HTTP body](#1-request). |
| Reply | Chunks from [section 2](#chunk-types), each with the request's `requestId`. A frame without `requestId` goes to the oldest open request — fine if you answer one request at a time. |
| End of a reply | A `finish` chunk without `index`, or an `error` chunk. With several choices (`index`), send `{"type":"done","requestId"}` after the last `finish`. |
| Cancel | On `{"type":"cancel","requestId"}`, stop generating. Frames for it that arrive later are ignored. |
| Connection | One socket per URL, opened on the first request and closed after 30 s with nothing in flight. Close codes `1008`, `1003` and `4000`–`4499` are not retried (use them for auth failures); any other close before output is retried, after output it ends the reply with `STREAM_INTERRUPTED`. |
| Auth | Browsers can't set headers on a WebSocket. Use a cookie, or a token in the URL: pass `webSocketTransport({ url })` a function that returns the URL with a fresh token; it runs on every connect. |
| Timeout | Same silence `timeout` as HTTP. Any frame counts as activity, so during long pauses send one the client ignores, e.g. `{"type":"keep-alive"}`. |

**Already have a WebSocket API with its own messages?** Map them on the frontend instead of changing the backend:

```ts
import { webSocketTransport } from '@cognikit/core';

// Create once (module scope or useMemo) so requests share the connection.
const transport = webSocketTransport({
  encode: ({ requestId, body }) => JSON.stringify({ action: 'ask', id: requestId, history: body.messages }),
  decode: (message) => {
    const m = message as { event: string; token?: string };
    if (m.event === 'token') return [{ type: 'text-delta', textDelta: m.token ?? '' }];
    if (m.event === 'end') return [{ type: 'finish', finishReason: 'stop' }];
    return []; // ignore everything else
  },
});

useChat({ api: 'wss://api.example.com/socket', transport });
```

`decode` returns CogniKit chunks; a reply ends when it returns an `error` chunk or a `finish` without `index`. Validation of the chunks you return is up to you. On Node 18–20, which have no global `WebSocket`, pass one: `webSocketTransport({ WebSocket })` from the `ws` package.

### Python (FastAPI)

```python
import asyncio, json
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

app = FastAPI()

@app.websocket("/api/chat")
async def chat(ws: WebSocket):
    await ws.accept()
    running: dict[str, asyncio.Task] = {}

    async def reply(request_id: str, body: dict):
        send = lambda chunk: ws.send_text(json.dumps({**chunk, "requestId": request_id}))
        try:
            async for text in generate_reply(body["messages"]):
                await send({"type": "text-delta", "textDelta": text})
            await send({"type": "finish", "finishReason": "stop"})
        except asyncio.CancelledError:
            pass
        except Exception:
            await send({"type": "error", "error": "Generation failed"})
        finally:
            running.pop(request_id, None)

    try:
        while True:
            frame = json.loads(await ws.receive_text())
            if frame.get("type") == "request":
                running[frame["requestId"]] = asyncio.create_task(reply(frame["requestId"], frame))
            elif frame.get("type") == "cancel" and frame["requestId"] in running:
                running[frame["requestId"]].cancel()
    except WebSocketDisconnect:
        for task in running.values():
            task.cancel()
```

## 6. Backend examples

A complete, runnable backend covering every case in this spec — text, tool calls, reasoning, keep-alives, errors, retries, over HTTP and WebSocket — is in [`apps/reference-backend`](../apps/reference-backend/src/server.ts) (plain Node, no dependencies).

Each example below streams a reply from `generateReply(messages)` — your code that calls a model, an agent, or anything else and yields text pieces.

### JavaScript (Web standard: Next.js route handlers, Hono, Bun, Deno, Cloudflare Workers)

```ts
export async function POST(req: Request) {
  const { messages } = await req.json();
  const encoder = new TextEncoder();

  const body = new ReadableStream({
    async start(controller) {
      const send = (chunk: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      try {
        for await (const text of generateReply(messages, req.signal)) {
          send({ type: 'text-delta', textDelta: text });
        }
        send({ type: 'finish', finishReason: 'stop' });
      } catch {
        send({ type: 'error', error: 'Generation failed' });
      }
      controller.close();
    },
  });

  return new Response(body, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  });
}
```

### Node.js (Express)

```ts
app.post('/api/chat', express.json(), async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  const send = (chunk: object) => res.write(`data: ${JSON.stringify(chunk)}\n\n`);

  let disconnected = false;
  res.on('close', () => { disconnected = true; });

  try {
    for await (const text of generateReply(req.body.messages)) {
      if (disconnected) break;
      send({ type: 'text-delta', textDelta: text });
    }
    send({ type: 'finish', finishReason: 'stop' });
  } catch {
    send({ type: 'error', error: 'Generation failed' });
  }
  res.end();
});
```

### Python (FastAPI)

```python
import json
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

app = FastAPI()

def sse(chunk: dict) -> str:
    return f"data: {json.dumps(chunk)}\n\n"

@app.post("/api/chat")
async def chat(request: Request):
    body = await request.json()

    async def events():
        try:
            async for text in generate_reply(body["messages"]):
                if await request.is_disconnected():
                    break
                yield sse({"type": "text-delta", "textDelta": text})
            yield sse({"type": "finish", "finishReason": "stop"})
        except Exception:
            yield sse({"type": "error", "error": "Generation failed"})

    return StreamingResponse(events(), media_type="text/event-stream")
```

### Checklist

- [ ] `Content-Type: text/event-stream`, and no response buffering or compression in any proxy in between (for nginx: `X-Accel-Buffering: no`).
- [ ] Every event is `data: <one JSON object>` + blank line.
- [ ] `finish` is the last chunk; `finishReason: "tool-calls"` when the turn ends in tool calls.
- [ ] Errors you can detect before streaming use an HTTP status; errors mid-stream use an `error` chunk.
- [ ] Generation stops when the client disconnects.
- [ ] Pauses longer than a few seconds (slow tools, long thinking) send `: keep-alive` comments, so clients don't time out.
- [ ] WebSocket: every reply frame carries its `requestId`; a reply ends with `finish` or `error`; `cancel` stops generation.
- [ ] Check it against the [reference backend's end-to-end tests](../apps/reference-backend/src/__tests__/e2e.test.ts) or the playground (`pnpm playground:dev`).
