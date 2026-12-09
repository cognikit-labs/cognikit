---
"@cognikit/core": minor
---

Adds voice agents: `useVoice` (in `@cognikit/core/react`) and the framework-free `createVoiceSession` (in the new `@cognikit/core/voice` entry) connect a page to the app's own voice agent backend over WebSocket or WebRTC, using the new [voice protocol](https://github.com/cognikit-labs/cognikit/blob/main/docs/voice-protocol.md).

- Microphone permission and capture (16 kHz PCM16 over WebSocket, media tracks over WebRTC), agent audio playback with barge-in (`interrupt`), and `open` or `push-to-talk` microphone modes.
- A transcript merged into turns, and `agentState` (`listening`, `thinking`, `speaking`).
- The agent asks the page to act through tool calls, answered by `onToolCall` (or later with `addToolResult`), like `useChat`; app data flows with `sendMessage` / `onMessage`, typed input with `sendText`.
- An `end` event separates a deliberate hang-up from a dropped connection; drops reconnect (3 tries by default), calling `url()` again for a fresh session and `onReady` so the page can re-send its state.
- `webSocketVoiceTransport({ encode, decode })` adapts backends with their own JSON events, and the optional `decodeFrame` / `encodeAudio` codec hook adapts another wire format (binary frames included); `webRtcVoiceTransport` posts an SDP offer as JSON and uses a `cognikit` data channel.

`@cognikit/core` now declares `"sideEffects": false`, so bundlers drop the parts of an entry an app doesn't import (for example, `useVoice` without `useChat`).
