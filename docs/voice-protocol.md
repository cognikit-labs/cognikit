# CogniKit Voice Protocol

How a frontend using `useVoice` (`@cognikit/core/react`) or `createVoiceSession` (`@cognikit/core/voice`) talks to **your voice agent backend**. Your backend runs speech-to-text, the model or agent, and text-to-speech, in any language and with any framework. CogniKit handles the browser side: the microphone, playing the agent's audio, transcripts, page actions the agent asks for, and reconnecting.

```
browser (useVoice)  ── mic audio + JSON events ──►  your voice agent  ──►  STT, LLM, TTS, tools
                    ◄── agent audio + JSON events ──
```

One call is one connection. Two transports carry it, with the same JSON events:

- **WebSocket** ([section 3](#3-websocket)): audio as raw PCM in binary frames, events as JSON text frames. Simple to serve; CogniKit captures and plays the audio itself.
- **WebRTC** ([section 4](#4-webrtc)): audio as WebRTC media tracks, events over a data channel. The browser handles echo cancellation, jitter and packet loss. Better for hands-free use and poor networks.

The frontend picks WebSocket for `ws://`/`wss://` URLs and WebRTC for `http://`/`https://` URLs (the URL you POST the offer to).

## 1. Events

Every event is one JSON object with a `type` (kebab-case) and camelCase fields. Optional fields are omitted when unset.

### Agent → client

| `type` | Fields | Meaning |
|---|---|---|
| `ready` | `outputSampleRate?: number` | The agent is ready for the call. Reply to `start` with it. The client sends no `message`, `text` or `tool-result` before it. `outputSampleRate` is the rate of the agent's WebSocket audio (default `24000`). |
| `user-transcript` | `text: string`, `final: boolean` | What the user said. Interim results (`final: false`) replace each other until a final one. |
| `agent-transcript` | `text: string` | A piece of what the agent says, usually a sentence. Consecutive pieces form one agent turn. Send sentence-level text, not every word. |
| `agent-started-speaking` | — | The agent's audio starts. |
| `agent-stopped-speaking` | — | The agent's audio ended (or was interrupted). |
| `user-started-speaking` | — | Optional: your VAD heard the user start. |
| `user-stopped-speaking` | — | Optional: your VAD heard the user stop. |
| `interrupt` | — | WebSocket: drop agent audio the client hasn't played yet (barge-in). Send it when the user talks over the agent. |
| `tool-call` | `toolCall: { id, function: { name, arguments } }` | Ask the page to do something (see below). `arguments` is a JSON string, as in the [chat protocol](./protocol.md#chunk-types). |
| `message` | `data: any` | Anything app-defined: a notification for the page. |
| `error` | `error: string`, `code?: string` | Something failed. The call stays up unless you close it. |
| `end` | `reason?: string` | The agent ends the call on purpose (the conversation is over, the user asked to stop, long silence). Close the connection after it. The client does **not** reconnect. |

The client ignores event types it doesn't know (so you can add your own) and `{"type":"keep-alive"}`. An event missing a required field is reported to the app as an `error` with code `INVALID_EVENT`.

### Client → agent

| `type` | Fields | Meaning |
|---|---|---|
| `start` | `inputSampleRate?: number`, `metadata?: object` | First event of every connection. `inputSampleRate` is the rate of the client's WebSocket audio (always `16000` today). `metadata` is whatever the app passed. Answer with `ready`. |
| `tool-result` | `toolCallId: string`, `result?: any`, `error?: { name, message }` | The answer to a `tool-call`. Sent exactly once per call, unless the connection closes first. |
| `message` | `data: any` | Anything app-defined, e.g. what is on screen now. |
| `text` | `text: string` | Typed input. Treat it as a finished user turn, like speech. The client already shows it, so don't echo it back as `user-transcript`. |
| `mute` | `muted: boolean` | The user muted or unmuted the microphone. Informational: while muted, a WebSocket client sends no audio and a WebRTC client sends silence. |

### Tool calls: the agent asks the page to act

A voice agent often needs the page to do something — fill a form field, save an answer and move to the next screen, look something up that only the browser knows. Send a `tool-call`; the app runs it in `onToolCall` and the client replies with a `tool-result`:

```
agent  → {"type":"tool-call","toolCall":{"id":"t1","function":{"name":"submit_answer","arguments":"{\"value\":4}"}}}
client → {"type":"tool-result","toolCallId":"t1","result":{"saved":true,"next":"q2"}}
```

- The app's result is passed through as `result`. If the app's handler throws, the client sends `error: { name, message }` instead. Have your agent say something sensible either way.
- Don't wait forever: if no result comes in a reasonable time (say 20 s), tell the user and carry on. Accept a late result.
- Tool call ids only mean something on the connection that sent them. After a reconnect the client starts fresh.

### What the page tells the agent

Use `message` events in both directions for state that isn't a request: the screen the user is on, a "the survey ended" notification, and so on. CogniKit passes `data` through unchanged. In `onReady` (which runs after every `ready`, including after a reconnect) the app sends whatever the agent needs to pick up where the page is.

## 2. A call, start to end

```
client opens the connection (WebSocket, or WebRTC offer/answer + data channel)
client → start {inputSampleRate, metadata}
agent  → ready {outputSampleRate}
client → message {…what's on screen…}                (from onReady)
agent  → agent-started-speaking, agent-transcript, audio…, agent-stopped-speaking
client → audio…                                       (the user talks)
agent  → user-transcript {final: true}
agent  → tool-call  /  client → tool-result
…
agent  → agent-transcript "Thanks, goodbye!", audio…
agent  → end {reason: "completed"}
agent closes the connection
```

### Ending and reconnecting

| What happens | What the client does |
|---|---|
| Agent sends `end`, then closes | The call is over. No reconnect. |
| App calls `disconnect()` | The client closes the connection. Stop the agent when you see it close. |
| Connection drops without `end` (network, server restart) | Reconnects: default 3 tries, 1 s, 3 s, then 10 s apart. Each try opens a **new** connection, sends `start` again and waits for `ready`. |
| Connection refused, or no `ready` within 15 s | Same as a drop: retried, up to the same limit. |

So **always send `end` before you hang up on purpose**: without it the client can't tell "the agent ended the call" from "the network dropped", and reconnects.

Each try gets the URL afresh from the app (its `url` option may be a function), so the app can create a new backend session and token per connection. Nothing of the old connection carries over: keep the conversation's progress in your backend or in the page, and resume from what the page sends in `onReady`.

## 3. WebSocket

- **Text frames** carry the JSON events, one per frame.
- **Binary frames** carry audio: raw PCM, 16-bit signed little-endian, mono.
  - Client → agent: 16 kHz (`inputSampleRate` in `start`), about 20 ms per frame. Nothing is sent while the user is muted.
  - Agent → client: at `outputSampleRate` from `ready` (default 24 kHz), any frame size. The client queues and plays frames back to back; `interrupt` drops what's queued. Send audio at about real-time pace, as TTS would play it, so `interrupt` and `end` line up with what the user hears. After `end`, the client lets audio it already has finish playing.
- **Auth**: browsers can't set headers on a WebSocket. Put a short-lived token in the URL (`wss://…/call?token=…`) or use a cookie.
- **Closing**: close with `1000` after `end`. Any close without `end` is treated as a drop.

### Python (FastAPI) skeleton

```python
import json
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

app = FastAPI()

@app.websocket("/voice")
async def voice(ws: WebSocket):
    await ws.accept()
    send = lambda event: ws.send_text(json.dumps(event))
    agent = None
    try:
        while True:
            msg = await ws.receive()
            if msg.get("bytes") is not None:          # PCM16 mono at inputSampleRate
                await agent.hear(msg["bytes"])
                continue
            event = json.loads(msg["text"])
            if event["type"] == "start":
                agent = start_agent(event, send)      # your STT → LLM → TTS pipeline
                await send({"type": "ready", "outputSampleRate": 24000})
            elif event["type"] == "text":
                await agent.user_said(event["text"])
            elif event["type"] == "tool-result":
                agent.resolve_tool(event["toolCallId"], event.get("result"), event.get("error"))
            elif event["type"] == "message":
                await agent.on_page_message(event["data"])
    except WebSocketDisconnect:
        if agent:
            await agent.stop()

# Inside the agent:
#   speech:  await send({"type": "agent-started-speaking"})
#            await send({"type": "agent-transcript", "text": sentence})
#            await ws.send_bytes(pcm16_24khz)          # as TTS produces it
#            await send({"type": "agent-stopped-speaking"})
#   barge-in: await send({"type": "interrupt"})
#   hang up: await send({"type": "end", "reason": "completed"}); await ws.close(1000)
```

## 4. WebRTC

1. The client creates an `RTCPeerConnection` with one audio track (the microphone; receive-only if the app turned the microphone off) and a data channel labeled `cognikit`.
2. It gathers ICE candidates, then `POST`s the offer to the URL as JSON:

   ```
   POST https://api.example.com/voice/offer
   Content-Type: application/json

   {"sdp":"v=0…","type":"offer"}
   ```

3. Your backend answers `200` with `{"sdp":"v=0…","type":"answer"}`. Any other status fails this try (and is retried like a drop).
4. When the data channel opens, the client sends `start`. Everything from [section 1](#1-events) flows over the data channel as JSON text messages.
5. Audio flows as WebRTC media: your agent's audio track is played by the browser. There is no `outputSampleRate`, no binary data on the channel, and no need for `interrupt` (stop sending audio instead).

Headers for the `POST` (e.g. `Authorization`) come from the app's `headers` option. The call ends when the data channel or the peer connection closes; as with WebSocket, send `end` first if you end it on purpose.

## 5. Porting from Pipecat

A Pipecat pipeline already produces everything this protocol needs; only the edge changes. Replace the RTVI serializer (or the RTVI processor on the data channel) with one that maps frames to these events. The mapping, with frame names as of Pipecat 0.0.9x (check your version):

| Pipecat | CogniKit event |
|---|---|
| `OutputAudioRawFrame` | WebSocket: binary frame (resample to `outputSampleRate`). WebRTC: the transport sends it as media. |
| binary from client | `InputAudioRawFrame` (16 kHz, mono) |
| `TranscriptionFrame` / `InterimTranscriptionFrame` | `user-transcript` with `final: true` / `false` |
| sentence-level TTS text (`TTSTextFrame` aggregated by sentence) | `agent-transcript` |
| `BotStartedSpeakingFrame` / `BotStoppedSpeakingFrame` | `agent-started-speaking` / `agent-stopped-speaking` |
| `UserStartedSpeakingFrame` / `UserStoppedSpeakingFrame` | `user-started-speaking` / `user-stopped-speaking` |
| interruption frame | `interrupt` |
| server messages to the client (RTVI `server-message`) | `message` with your payload as `data`, or a `tool-call` when the agent needs an answer |
| client messages (RTVI `client-message`) | `message` |
| `send-text` | `text` |
| `EndFrame` after a deliberate goodbye | `end`, then close |

And on the frontend, the Pipecat client's calls map to `useVoice`:

| `@pipecat-ai/client-js` | `useVoice` |
|---|---|
| `connect({ wsUrl })` | `connect()`, with the URL from the `url` option |
| `onBotReady` | `onReady` |
| `sendClientMessage(type, data)` | `sendMessage(data)` |
| `onServerMessage` | `onMessage`, or `onToolCall` for requests that need an answer |
| `onUserTranscript`, `onBotOutput` | `transcript` (already merged into turns) |
| `onBotStartedSpeaking` | `agentState === 'speaking'` |
| `enableMic(on)` | `setMicEnabled(on)`; `micMode: 'push-to-talk'` mutes by default and when the agent speaks |
| `sendText(text)` | `sendText(text)` |
| `onDisconnected` + your reconnect loop | built in: `status === 'reconnecting'`, `onEnd` when the call is over for good |

## 6. Checklist

- [ ] Answer `start` with `ready`; send nothing app-level before it.
- [ ] Send `agent-transcript` per sentence, not per word.
- [ ] Send `agent-started-speaking` / `agent-stopped-speaking` around each spoken turn.
- [ ] WebSocket audio: PCM16 LE mono; agent audio at the `outputSampleRate` you announced; `interrupt` on barge-in.
- [ ] Every `tool-call` has a unique `id`; handle a missing or late `tool-result`.
- [ ] Send `end` before hanging up on purpose; close with `1000`.
- [ ] Don't echo `text` input back as `user-transcript`.
- [ ] A reconnect is a new connection: resume from what the page sends after `ready`.
- [ ] Try it against the playground (`pnpm playground:dev`, Voice tab) or the reference backend's scripted agent (`apps/reference-backend/src/voice.ts`).

## 7. Other wire formats (codec hook)

This protocol is the primary one: new backends should speak it. For a backend that can't change its wire format yet (for example Pipecat's `ProtobufFrameSerializer`, which puts messages and audio in protobuf binary frames), `webSocketVoiceTransport` has an optional codec hook. The app writes the codec; CogniKit ships no vendor formats.

| Option | Does |
|---|---|
| `decodeFrame(data)` | Gets every frame, text (`string`) or binary (`ArrayBuffer`), and returns CogniKit events plus `{ type: 'audio', pcm, sampleRate? }` items (PCM16 mono; `sampleRate` defaults to `outputSampleRate`). When set, it replaces `decode` and the "binary frames are audio" rule. A thrown error becomes a `PARSE_ERROR` event. |
| `encode(event)` | May return a `string` or an `ArrayBuffer`, or `undefined` to send nothing. `start` goes through it too, so a codec can turn it into the backend's own handshake. |
| `encodeAudio(pcm, sampleRate)` | Wraps each 16 kHz microphone frame; `undefined` drops it. Default: raw PCM16. |

The codec must still produce the events the session relies on: `ready` once the agent is ready, and `end` before the agent hangs up on purpose (otherwise the session reconnects).

