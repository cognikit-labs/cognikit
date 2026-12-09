/**
 * Voice over WebSocket: JSON events in text frames, PCM16 mono audio in
 * binary frames (16 kHz from the client, `outputSampleRate` from the agent).
 * See docs/voice-protocol.md, section 3.
 */

import type { WebSocketConstructor, WebSocketLike } from '../stream/websocket.js';
import { DEFAULT_OUTPUT_SAMPLE_RATE, INPUT_SAMPLE_RATE } from './audio.js';
import { decodeVoiceMessage } from './protocol.js';
import { type VoiceConnection, type VoiceTransport, abortError } from './transport.js';
import type { VoiceClientEvent, VoiceServerEvent } from './types.js';

export interface WebSocketVoiceTransportOptions {
  /** `WebSocket` implementation. Default: `globalThis.WebSocket`. */
  WebSocket?: WebSocketConstructor;
  /** WebSocket subprotocols. */
  protocols?: string | string[];
  /**
   * Build a frame from an event, for a backend with its own messages.
   * Default: `JSON.stringify`. Return `undefined` to send nothing.
   */
  encode?: (event: VoiceClientEvent) => string | ArrayBuffer | undefined;
  /**
   * Turn one parsed JSON message into events, for a backend with its own
   * messages. Default: decode it as a CogniKit voice event. Binary frames
   * are audio unless `decodeFrame` is set.
   */
  decode?: (message: unknown) => VoiceServerEvent[];
  /**
   * Escape hatch for a backend with another wire format (e.g. protobuf):
   * turn every frame, text or binary, into events and audio. When set, it
   * replaces `decode` and the binary-frames-are-audio rule. CogniKit's own
   * protocol stays the default; see docs/voice-protocol.md, section 7.
   */
  decodeFrame?: (data: string | ArrayBuffer) => VoiceFrame[];
  /**
   * Wrap a microphone frame (PCM16 mono at `sampleRate`) for a backend with
   * another wire format. Default: send the raw PCM16. Return `undefined` to
   * drop the frame.
   */
  encodeAudio?: (pcm: ArrayBuffer, sampleRate: number) => string | ArrayBuffer | undefined;
}

/** What `decodeFrame` returns: agent events, and audio to play (PCM16 mono). */
export type VoiceFrame =
  | VoiceServerEvent
  | { type: 'audio'; pcm: ArrayBuffer; sampleRate?: number };

type VoiceSocket = Omit<WebSocketLike, 'send'> & { send(data: string | ArrayBuffer): void };

const OPEN = 1;

function binary(data: unknown): ArrayBuffer | undefined {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  return undefined;
}

/** A voice transport over WebSocket. Picked by default for `ws://` and `wss://` URLs. */
export function webSocketVoiceTransport(
  options: WebSocketVoiceTransportOptions = {},
): VoiceTransport {
  return {
    connect(request) {
      const { signal, audio, microphone } = request;
      return new Promise<VoiceConnection>((resolve, reject) => {
        if (signal.aborted) {
          reject(abortError(signal));
          return;
        }
        const Ctor =
          options.WebSocket ?? (globalThis as { WebSocket?: WebSocketConstructor }).WebSocket;
        if (!Ctor) {
          reject(
            Object.assign(new Error('No WebSocket implementation found: pass { WebSocket }'), {
              retryable: false,
            }),
          );
          return;
        }

        let socket: VoiceSocket;
        try {
          socket = new Ctor(request.url, options.protocols) as unknown as VoiceSocket;
        } catch (err) {
          reject(
            Object.assign(err instanceof Error ? err : new Error(String(err)), {
              retryable: false,
            }),
          );
          return;
        }
        socket.binaryType = 'arraybuffer';

        let opened = false;
        let closedByClient = false;
        let micEnabled = false;
        let outputSampleRate = DEFAULT_OUTPUT_SAMPLE_RATE;
        let stopCapture: (() => void) | undefined;

        const onAbort = () => {
          closedByClient = true;
          socket.close(1000, 'aborted');
          reject(abortError(signal));
        };
        signal.addEventListener('abort', onAbort, { once: true });

        const emit = (event: VoiceServerEvent) => {
          if (event.type === 'ready' && event.outputSampleRate) {
            outputSampleRate = event.outputSampleRate;
          }
          if (event.type === 'interrupt') audio?.flush();
          request.onEvent(event);
        };

        socket.addEventListener('message', ({ data }) => {
          if (closedByClient) return;
          if (options.decodeFrame) {
            const frame = typeof data === 'string' ? data : binary(data);
            if (frame === undefined) return;
            let frames: VoiceFrame[];
            try {
              frames = options.decodeFrame(frame);
            } catch (err) {
              frames = [
                {
                  type: 'error',
                  error: `Could not decode: ${(err as Error).message}`,
                  code: 'PARSE_ERROR',
                },
              ];
            }
            for (const item of frames) {
              if (item.type === 'audio') audio?.play(item.pcm, item.sampleRate ?? outputSampleRate);
              else emit(item);
            }
            return;
          }
          if (typeof data === 'string') {
            let events: VoiceServerEvent[];
            if (options.decode) {
              try {
                events = options.decode(JSON.parse(data));
              } catch (err) {
                events = [
                  {
                    type: 'error',
                    error: `Could not decode: ${(err as Error).message}`,
                    code: 'PARSE_ERROR',
                  },
                ];
              }
            } else {
              events = decodeVoiceMessage(data);
            }
            for (const event of events) emit(event);
            return;
          }
          const pcm = binary(data);
          if (pcm) audio?.play(pcm, outputSampleRate);
        });

        socket.addEventListener('open', () => {
          opened = true;
          signal.removeEventListener('abort', onAbort);
          if (microphone && audio) {
            audio
              .capture(microphone, INPUT_SAMPLE_RATE, (frame) => {
                if (!micEnabled || socket.readyState !== OPEN) return;
                const out = options.encodeAudio
                  ? options.encodeAudio(frame, INPUT_SAMPLE_RATE)
                  : frame;
                if (out !== undefined) socket.send(out);
              })
              .then(
                (stop) => {
                  if (closedByClient) stop();
                  else stopCapture = stop;
                },
                (err: Error) =>
                  emit({
                    type: 'error',
                    error: `Microphone capture failed: ${err.message}`,
                    code: 'AUDIO_ERROR',
                  }),
              );
          }
          resolve({
            send(event) {
              if (socket.readyState !== OPEN) return;
              const out = options.encode ? options.encode(event) : JSON.stringify(event);
              if (out !== undefined) socket.send(out);
            },
            setMicEnabled(enabled) {
              micEnabled = enabled;
            },
            close() {
              if (closedByClient) return;
              closedByClient = true;
              stopCapture?.();
              socket.close(1000, 'client disconnect');
            },
          });
        });

        socket.addEventListener('close', ({ code, reason }) => {
          signal.removeEventListener('abort', onAbort);
          stopCapture?.();
          if (opened) audio?.flush();
          const message = `WebSocket closed (code ${code}${reason ? `: ${reason}` : ''})`;
          if (!opened) {
            reject(Object.assign(new Error(message), { closeCode: code }));
            return;
          }
          if (!closedByClient) request.onClose({ reason: message });
        });
        // A failed connection is followed by `close`, which reports it.
        socket.addEventListener('error', () => {});
      });
    },
  };
}
