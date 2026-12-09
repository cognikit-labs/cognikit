// Public API of @cognikit/core/voice. Framework-free; `useVoice` is in @cognikit/core/react.

export { createVoiceSession } from './session.js';
export type {
  VoiceCallHelpers,
  VoiceOptions,
  VoiceReconnectOptions,
  VoiceSession,
  VoiceSnapshot,
} from './session.js';
export type {
  AgentState,
  VoiceClientEvent,
  VoiceEnd,
  VoiceError,
  VoiceServerEvent,
  VoiceStatus,
  VoiceTurn,
} from './types.js';
export { decodeVoiceEvent, decodeVoiceMessage } from './protocol.js';
export type { VoiceConnectRequest, VoiceConnection, VoiceTransport } from './transport.js';
export { webSocketVoiceTransport } from './websocket.js';
export type { VoiceFrame, WebSocketVoiceTransportOptions } from './websocket.js';
export { webRtcVoiceTransport } from './webrtc.js';
export type { WebRtcVoiceTransportOptions } from './webrtc.js';
export {
  DEFAULT_OUTPUT_SAMPLE_RATE,
  INPUT_SAMPLE_RATE,
  createBrowserAudio,
  createResampler,
  floatToPcm16,
  pcm16ToFloat,
} from './audio.js';
export type { VoiceAudio } from './audio.js';
