/**
 * Audio for the WebSocket voice transport: microphone capture as 16 kHz
 * PCM16 frames, and playback of the agent's PCM16 audio. (WebRTC uses the
 * browser's own media handling instead.)
 */

/** Sample rate of the client's WebSocket audio. */
export const INPUT_SAMPLE_RATE = 16_000;
/** Default sample rate of the agent's WebSocket audio. */
export const DEFAULT_OUTPUT_SAMPLE_RATE = 24_000;
/** Samples per captured frame at 16 kHz: 20 ms. */
const FRAME_SAMPLES = 320;

/** Audio input and output for a voice call. Replace it in tests, or to route audio elsewhere. */
export interface VoiceAudio {
  /**
   * Start sending the microphone as PCM16 mono frames at `sampleRate`.
   * Resolves with a function that stops capturing.
   */
  capture(
    stream: MediaStream,
    sampleRate: number,
    onFrame: (pcm: ArrayBuffer) => void,
  ): Promise<() => void>;
  /** Queue PCM16 mono audio at `sampleRate` to play after what is already queued. */
  play(pcm: ArrayBuffer, sampleRate: number): void;
  /** Drop queued audio and stop what is playing. */
  flush(): void;
  /** Release the audio device once queued audio has played (call `flush` first to stop at once). */
  close(): void;
}

/** Float samples in [-1, 1] to 16-bit signed little-endian PCM. */
export function floatToPcm16(samples: Float32Array): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(samples.length * 2));
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] as number));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return view.buffer;
}

/** 16-bit signed little-endian PCM to float samples. A trailing odd byte is ignored. */
export function pcm16ToFloat(pcm: ArrayBuffer): Float32Array {
  const view = new DataView(pcm);
  const out = new Float32Array(Math.floor(pcm.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

/**
 * A streaming linear resampler: feed it consecutive chunks, get the
 * resampled signal back chunk by chunk, with no gaps at chunk boundaries.
 */
export function createResampler(from: number, to: number): (input: Float32Array) => Float32Array {
  if (from === to) return (input) => input;
  const step = from / to;
  /** Position of the next output sample, in input samples from the current chunk's start. */
  let t = 0;
  /** Last sample of the previous chunk (index -1). */
  let prev = 0;
  return (input) => {
    const n = input.length;
    if (n === 0) return input;
    const at = (i: number) => (i < 0 ? prev : (input[i] as number));
    const out: number[] = [];
    while (t <= n - 1) {
      const i = Math.floor(t);
      const frac = t - i;
      const a = at(i);
      const b = i + 1 < n ? at(i + 1) : a;
      out.push(a + (b - a) * frac);
      t += step;
    }
    t -= n;
    prev = input[n - 1] as number;
    return Float32Array.from(out);
  };
}

/** The capture worklet: posts each block of input samples to the main thread. */
const CAPTURE_WORKLET = `
class CogniKitCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor('cognikit-capture', CogniKitCapture);
`;

/** True where the Web Audio API is available (browsers, not Node). */
export function hasWebAudio(): boolean {
  return typeof (globalThis as { AudioContext?: unknown }).AudioContext === 'function';
}

/**
 * Microphone capture and playback with the Web Audio API. Create it in a
 * user gesture (a click) so the browser lets it play sound.
 */
export function createBrowserAudio(): VoiceAudio {
  const context = new AudioContext();
  void context.resume();
  let workletLoaded: Promise<void> | undefined;
  let playing = new Set<AudioBufferSourceNode>();
  let nextStart = 0;

  function flush(): void {
    for (const source of playing) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    playing = new Set();
    nextStart = 0;
  }

  function loadWorklet(): Promise<void> {
    workletLoaded ??= (async () => {
      const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'text/javascript' }));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    return workletLoaded;
  }

  return {
    async capture(stream, sampleRate, onFrame) {
      await loadWorklet();
      const source = context.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(context, 'cognikit-capture');
      const resample = createResampler(context.sampleRate, sampleRate);
      let pending = new Float32Array(0);
      node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const chunk = resample(event.data);
        const joined = new Float32Array(pending.length + chunk.length);
        joined.set(pending);
        joined.set(chunk, pending.length);
        let offset = 0;
        while (joined.length - offset >= FRAME_SAMPLES) {
          onFrame(floatToPcm16(joined.subarray(offset, offset + FRAME_SAMPLES)));
          offset += FRAME_SAMPLES;
        }
        pending = joined.slice(offset);
      };
      // The worklet only runs while connected to the graph; its output is silent.
      source.connect(node);
      node.connect(context.destination);
      return () => {
        node.port.onmessage = null;
        source.disconnect();
        node.disconnect();
      };
    },

    play(pcm, sampleRate) {
      const samples = pcm16ToFloat(pcm);
      if (samples.length === 0) return;
      const buffer = context.createBuffer(1, samples.length, sampleRate);
      buffer.getChannelData(0).set(samples);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      nextStart = Math.max(nextStart, context.currentTime);
      source.start(nextStart);
      nextStart += buffer.duration;
      playing.add(source);
      source.onended = () => playing.delete(source);
    },

    flush,

    close() {
      // Let the agent's last words finish (e.g. a goodbye before `end`), up to 10 s.
      const remaining = Math.min(10, Math.max(0, nextStart - context.currentTime));
      setTimeout(() => void context.close(), remaining * 1000);
    },
  };
}
