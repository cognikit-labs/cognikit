/**
 * Voice over WebRTC: the client POSTs an SDP offer as JSON to the URL and
 * gets the answer back; audio flows as media tracks and the JSON events over
 * a data channel labeled `cognikit`. See docs/voice-protocol.md, section 4.
 */

import { decodeVoiceMessage } from './protocol.js';
import { type VoiceConnection, type VoiceTransport, abortError } from './transport.js';

export interface WebRtcVoiceTransportOptions {
  /** STUN/TURN servers. Default: none (fine on the same network or with a public backend). */
  iceServers?: RTCIceServer[];
  /** Longest wait for ICE candidates before sending the offer, in ms. Default 2000. */
  iceGatheringTimeout?: number;
  /** `fetch` for the offer request. Default: `globalThis.fetch`. */
  fetch?: typeof fetch;
  /** `RTCPeerConnection` implementation. Default: `globalThis.RTCPeerConnection`. */
  RTCPeerConnection?: typeof RTCPeerConnection;
  /**
   * Play the agent's audio. Returns a function that stops it. Default: an
   * `<audio autoplay>` element that isn't added to the page.
   */
  playAudio?: (stream: MediaStream) => () => void;
}

export const DATA_CHANNEL_LABEL = 'cognikit';

function playWithAudioElement(stream: MediaStream): () => void {
  const Audio = (globalThis as { Audio?: new () => HTMLAudioElement }).Audio;
  if (!Audio) return () => {};
  const element = new Audio();
  element.autoplay = true;
  element.srcObject = stream;
  void element.play().catch(() => {});
  return () => {
    element.pause();
    element.srcObject = null;
  };
}

/** Resolves once ICE gathering completes, or after `timeout` ms with what was gathered. */
function iceGathered(pc: RTCPeerConnection, timeout: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, timeout);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function channelOpen(channel: RTCDataChannel, signal: AbortSignal): Promise<void> {
  if (channel.readyState === 'open') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      channel.removeEventListener('open', onOpen);
      channel.removeEventListener('close', onClose);
      signal.removeEventListener('abort', onAbort);
    };
    const onOpen = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error('The data channel closed before it opened'));
    };
    const onAbort = () => {
      cleanup();
      reject(abortError(signal));
    };
    channel.addEventListener('open', onOpen);
    channel.addEventListener('close', onClose);
    signal.addEventListener('abort', onAbort);
  });
}

/** A voice transport over WebRTC. Picked by default for `http://` and `https://` URLs. */
export function webRtcVoiceTransport(options: WebRtcVoiceTransportOptions = {}): VoiceTransport {
  return {
    async connect(request) {
      const { signal } = request;
      if (signal.aborted) throw abortError(signal);
      const PeerConnection =
        options.RTCPeerConnection ??
        (globalThis as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;
      const doFetch = options.fetch ?? globalThis.fetch;
      if (!PeerConnection) {
        throw Object.assign(new Error('WebRTC is not available here (no RTCPeerConnection)'), {
          retryable: false,
        });
      }

      const pc = new PeerConnection({ iceServers: options.iceServers ?? [] });
      const tracks = request.microphone?.getAudioTracks() ?? [];
      if (request.microphone && tracks.length > 0) {
        for (const track of tracks) pc.addTrack(track, request.microphone);
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }
      const channel = pc.createDataChannel(DATA_CHANNEL_LABEL);
      const play = options.playAudio ?? playWithAudioElement;
      let stopPlayback: (() => void) | undefined;
      let closed = false;

      const shutdown = () => {
        if (closed) return false;
        closed = true;
        stopPlayback?.();
        channel.close();
        pc.close();
        return true;
      };

      pc.addEventListener('track', (event) => {
        stopPlayback?.();
        stopPlayback = play(event.streams[0] ?? new MediaStream([event.track]));
      });
      channel.addEventListener('message', (event) => {
        if (closed || typeof event.data !== 'string') return;
        for (const e of decodeVoiceMessage(event.data)) request.onEvent(e);
      });

      try {
        await pc.setLocalDescription(await pc.createOffer());
        await iceGathered(pc, options.iceGatheringTimeout ?? 2000);
        const response = await doFetch(request.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...request.headers },
          body: JSON.stringify({ sdp: pc.localDescription?.sdp, type: 'offer' }),
          signal,
        });
        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw Object.assign(
            new Error(
              `Offer rejected: HTTP ${response.status}${text ? ` — ${text.slice(0, 200)}` : ''}`,
            ),
            { status: response.status },
          );
        }
        const answer = (await response.json()) as { sdp?: unknown };
        if (typeof answer?.sdp !== 'string') throw new Error('The offer answer has no "sdp"');
        await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
        await channelOpen(channel, signal);
      } catch (err) {
        shutdown();
        throw err;
      }

      const dropped = (reason: string) => {
        if (shutdown()) request.onClose({ reason });
      };
      channel.addEventListener('close', () => dropped('The data channel closed'));
      pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          dropped(`WebRTC connection ${pc.connectionState}`);
        }
      });

      const connection: VoiceConnection = {
        send(event) {
          if (!closed && channel.readyState === 'open') channel.send(JSON.stringify(event));
        },
        setMicEnabled(enabled) {
          for (const track of tracks) track.enabled = enabled;
        },
        close() {
          shutdown();
        },
      };
      return connection;
    },
  };
}
