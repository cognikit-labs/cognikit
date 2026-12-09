import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  type VoiceOptions,
  type VoiceSession,
  type VoiceSnapshot,
  createVoiceSession,
} from '../voice/session.js';

/** What `useVoice` returns: the call state plus actions. */
export interface UseVoiceHelpers
  extends VoiceSnapshot,
    Omit<VoiceSession, 'subscribe' | 'getSnapshot'> {}

/**
 * Talk to your voice agent backend from a React component: microphone,
 * agent audio, transcript, tool calls and reconnects. Nothing happens until
 * `connect()` — call it from a click so the browser allows audio.
 *
 * Options may change between renders (callbacks); the call uses the latest
 * ones. The call ends when the component unmounts.
 *
 * @example
 * ```tsx
 * const voice = useVoice({ url: 'wss://api.example.com/voice', micMode: 'push-to-talk' });
 * <button onClick={voice.connect}>Start</button>
 * ```
 */
export function useVoice(options: VoiceOptions): UseVoiceHelpers {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [session] = useState(() => createVoiceSession(() => optionsRef.current));
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );

  useEffect(() => () => session.disconnect(), [session]);

  return useMemo(
    () => ({
      ...snapshot,
      connect: session.connect,
      disconnect: session.disconnect,
      setMicEnabled: session.setMicEnabled,
      sendMessage: session.sendMessage,
      sendText: session.sendText,
      addToolResult: session.addToolResult,
    }),
    [snapshot, session],
  );
}
