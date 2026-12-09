# ADR 0009: Voice Agents

- **Status:** Accepted
- **Date:** 2026-12-08
- **Deciders:** Engineering Team
- **Supersedes:** None
- **Superseded by:** None

## Context

[ADR 0008](./0008-bring-your-own-backend.md) put "voice input and output" under "Later — only if users ask". A user now needs it: a survey platform whose backend runs a voice agent (built on Pipecat) that reads questions aloud, listens, and asks the page to save answers and move on. Their backend handoff wired the frontend to Pipecat's JS client.

Voice agents have the same shape as chat in ADR 0008: the backend owns the models (speech-to-text, LLM, text-to-speech), and the frontend needs a reliable, typed client. The browser side is where most of the fiddly work is: microphone permission and capture, resampling, playback and barge-in, WebRTC negotiation, mute/tap-to-talk, transcripts, and reconnecting without losing the page's state.

## Decision

1. **A CogniKit voice protocol**, separate from the chat protocol and documented in [voice-protocol.md](../voice-protocol.md): one call per connection, a small set of JSON events, audio as PCM16 over WebSocket or as media over WebRTC. The same events travel over both transports.
2. **Not Pipecat's RTVI protocol.** It is a vendor format (with a protobuf serializer over WebSocket); speaking it would make CogniKit track another project's changes, which ADR 0008 rejects for model providers. Backends map their framework's frames to CogniKit events at the edge (the spec includes a Pipecat mapping), and `webSocketVoiceTransport({ encode, decode })` lets the frontend adapt backends that have their own JSON events.
3. **The agent asks the page to act through tool calls.** A `tool-call` event, answered by `onToolCall` with a `tool-result` — the same `ToolCall` shape and callback as `useChat`. Page state flows as app-defined `message` events. Nothing domain-specific (surveys, blocks) goes into CogniKit.
4. **An explicit `end` event.** Without it a client can't tell "the agent hung up" from "the network dropped". With it, the rule is simple: no `end` means reconnect.
5. **Packaging per the ADR 0008 amendment:** the framework-free session and transports are the `@cognikit/core/voice` subpath; `useVoice` is in `@cognikit/core/react`. No new runtime dependency; audio uses Web Audio (an `AudioWorklet` loaded from a Blob URL) and WebRTC uses the browser's own APIs.

## Consequences

**Positive**

- Any voice agent backend, in any language or framework, gets a browser client by implementing a short spec.
- Page actions reuse the tool-call model apps already know from `useChat`.
- The reference backend's scripted voice agent and the playground's Voice tab make the protocol testable end to end without real speech services.

**Negative**

- Backends built on Pipecat (or LiveKit, etc.) must add a serializer or data-channel handler for CogniKit events instead of using the framework's own client.
- WebSocket audio is raw PCM16 (about 256 kbit/s up at 16 kHz); WebRTC is the better transport on poor networks.
- WebRTC has no dependency-free reference backend; it is covered by unit tests with a fake peer connection until a real backend exercises it.

## Alternatives considered

- **Use Pipecat's client inside CogniKit.** Rejected: ties CogniKit to one backend framework and its release cycle.
- **Reuse the chat protocol for voice.** Rejected: chat is request/response; a call is a long-lived, bidirectional session with audio.
- **WebSocket only, WebRTC later.** Rejected by the first user: hands-free calls need the browser's echo cancellation and jitter handling that WebRTC brings.

## Amendment: codec hook for other wire formats

The first user's agent can't switch away from Pipecat's protobuf serializer yet, and `encode`/`decode` only covered JSON text frames. `webSocketVoiceTransport` now also takes `decodeFrame` (every frame, text or binary, to events and audio) and `encodeAudio` (wraps microphone frames), and `encode` may return binary. These are an escape hatch: the CogniKit protocol stays the default and the recommended path, the codec lives in the app, and nothing vendor-specific ships in CogniKit ([voice-protocol.md, section 7](../voice-protocol.md#7-other-wire-formats-codec-hook)).
