import { describe, expect, it, vi } from 'vitest';
import type { WebSocketConstructor } from '../../stream/websocket.js';
import type { VoiceAudio } from '../../voice/audio.js';
import type { VoiceConnectRequest } from '../../voice/transport.js';
import type { VoiceServerEvent } from '../../voice/types.js';
import { webRtcVoiceTransport } from '../../voice/webrtc.js';
import { webSocketVoiceTransport } from '../../voice/websocket.js';

type Listener = (event: never) => void;

/** An in-memory WebSocket that opens on the next tick. */
class FakeSocket {
  static last: FakeSocket;
  static refuse = false;
  readyState = 0;
  binaryType = 'blob';
  sent: Array<string | ArrayBuffer> = [];
  closedWith: number | undefined;
  private listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {
    FakeSocket.last = this;
    setTimeout(() => {
      if (FakeSocket.refuse) return this.serverClose(4001, 'expired');
      this.readyState = 1;
      this.emit('open', {});
    }, 0);
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }
  close(code = 1000) {
    this.closedWith = code;
    this.serverClose(code, '');
  }
  emit(type: string, event: unknown) {
    for (const l of this.listeners.get(type) ?? []) (l as (e: unknown) => void)(event);
  }
  serverClose(code: number, reason: string) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close', { code, reason });
  }
  receive(data: unknown) {
    this.emit('message', { data });
  }
  get json() {
    return this.sent.filter((d) => typeof d === 'string').map((d) => JSON.parse(d as string));
  }
}

function fakeAudio() {
  let onFrame: ((pcm: ArrayBuffer) => void) | undefined;
  const audio = {
    played: [] as Array<{ bytes: number; rate: number }>,
    flushed: 0,
    stopped: false,
    async capture(_stream: MediaStream, rate: number, cb: (pcm: ArrayBuffer) => void) {
      expect(rate).toBe(16000);
      onFrame = cb;
      return () => {
        audio.stopped = true;
      };
    },
    play(pcm: ArrayBuffer, rate: number) {
      audio.played.push({ bytes: pcm.byteLength, rate });
    },
    flush() {
      audio.flushed++;
    },
    close() {},
    speak(bytes: number) {
      onFrame?.(new ArrayBuffer(bytes));
    },
  };
  return audio;
}

function request(overrides: Partial<VoiceConnectRequest> = {}) {
  const events: VoiceServerEvent[] = [];
  const closes: string[] = [];
  const req: VoiceConnectRequest = {
    url: 'wss://agent.test/call',
    microphone: null,
    audio: null,
    signal: new AbortController().signal,
    onEvent: (e) => events.push(e),
    onClose: ({ reason }) => closes.push(reason),
    ...overrides,
  };
  return { req, events, closes };
}

const WS = FakeSocket as unknown as WebSocketConstructor;

describe('webSocketVoiceTransport', () => {
  it('sends JSON events, decodes agent events and plays binary audio at the announced rate', async () => {
    const audio = fakeAudio();
    const { req, events } = request({ audio: audio as unknown as VoiceAudio });
    const connection = await webSocketVoiceTransport({ WebSocket: WS }).connect(req);
    const socket = FakeSocket.last;
    expect(socket.binaryType).toBe('arraybuffer');

    connection.send({ type: 'start', inputSampleRate: 16000 });
    expect(socket.json).toEqual([{ type: 'start', inputSampleRate: 16000 }]);

    socket.receive(new ArrayBuffer(4));
    socket.receive(JSON.stringify({ type: 'ready', outputSampleRate: 16000 }));
    socket.receive(new Uint8Array(8));
    socket.receive(JSON.stringify({ type: 'interrupt' }));
    expect(events.map((e) => e.type)).toEqual(['ready', 'interrupt']);
    expect(audio.played).toEqual([
      { bytes: 4, rate: 24000 },
      { bytes: 8, rate: 16000 },
    ]);
    expect(audio.flushed).toBe(1);
  });

  it('sends microphone frames only while the mic is enabled', async () => {
    const audio = fakeAudio();
    const { req } = request({
      audio: audio as unknown as VoiceAudio,
      microphone: {} as MediaStream,
    });
    const connection = await webSocketVoiceTransport({ WebSocket: WS }).connect(req);
    await Promise.resolve();
    audio.speak(640);
    connection.setMicEnabled(true);
    audio.speak(640);
    connection.setMicEnabled(false);
    audio.speak(640);
    expect(FakeSocket.last.sent.filter((d) => d instanceof ArrayBuffer)).toHaveLength(1);
    connection.close();
    expect(audio.stopped).toBe(true);
  });

  it('reports a server close, but not its own', async () => {
    const { req, closes } = request();
    const connection = await webSocketVoiceTransport({ WebSocket: WS }).connect(req);
    FakeSocket.last.serverClose(1011, 'deploy');
    expect(closes).toEqual(['WebSocket closed (code 1011: deploy)']);

    const second = request();
    const other = await webSocketVoiceTransport({ WebSocket: WS }).connect(second.req);
    other.close();
    expect(FakeSocket.last.closedWith).toBe(1000);
    expect(second.closes).toEqual([]);
    void connection;
  });

  it('rejects when the socket closes before opening', async () => {
    FakeSocket.refuse = true;
    try {
      await expect(
        webSocketVoiceTransport({ WebSocket: WS }).connect(request().req),
      ).rejects.toThrow('code 4001');
    } finally {
      FakeSocket.refuse = false;
    }
  });

  it('maps a custom backend with encode and decode', async () => {
    const { req, events } = request();
    const connection = await webSocketVoiceTransport({
      WebSocket: WS,
      encode: (event) => JSON.stringify({ kind: event.type }),
      decode: (m) => ((m as { kind: string }).kind === 'hello' ? [{ type: 'ready' }] : []),
    }).connect(req);
    connection.send({ type: 'text', text: 'hi' });
    FakeSocket.last.receive(JSON.stringify({ kind: 'hello' }));
    FakeSocket.last.receive(JSON.stringify({ kind: 'other' }));
    expect(FakeSocket.last.json).toEqual([{ kind: 'text' }]);
    expect(events).toEqual([{ type: 'ready' }]);
  });

  it('decodes every frame with decodeFrame: events and audio at their own rate', async () => {
    const audio = fakeAudio();
    const { req, events } = request({ audio: audio as unknown as VoiceAudio });
    await webSocketVoiceTransport({
      WebSocket: WS,
      decodeFrame: (data) => {
        if (typeof data === 'string') return [{ type: 'agent-transcript', text: data }];
        const kind = new Uint8Array(data)[0];
        if (kind === 1) return [{ type: 'ready' }];
        if (kind === 2) return [{ type: 'audio', pcm: data.slice(1), sampleRate: 16000 }];
        if (kind === 3) return [{ type: 'audio', pcm: data.slice(1) }];
        throw new Error('unknown frame');
      },
    }).connect(req);
    const socket = FakeSocket.last;
    socket.receive(new Uint8Array([1]).buffer);
    socket.receive(new Uint8Array([2, 0, 0, 0, 0]));
    socket.receive(new Uint8Array([3, 0, 0]).buffer);
    socket.receive('hello');
    socket.receive(new Uint8Array([9]).buffer);
    expect(events).toEqual([
      { type: 'ready' },
      { type: 'agent-transcript', text: 'hello' },
      { type: 'error', error: 'Could not decode: unknown frame', code: 'PARSE_ERROR' },
    ]);
    expect(audio.played).toEqual([
      { bytes: 4, rate: 16000 },
      { bytes: 2, rate: 24000 },
    ]);
  });

  it('wraps microphone frames with encodeAudio and sends binary or skipped events from encode', async () => {
    const audio = fakeAudio();
    const { req } = request({
      audio: audio as unknown as VoiceAudio,
      microphone: {} as MediaStream,
    });
    const connection = await webSocketVoiceTransport({
      WebSocket: WS,
      encode: (event) => (event.type === 'mute' ? undefined : new Uint8Array([7]).buffer),
      encodeAudio: (pcm, rate) => {
        expect(rate).toBe(16000);
        return pcm.byteLength > 2 ? new Uint8Array([pcm.byteLength]).buffer : undefined;
      },
    }).connect(req);
    await Promise.resolve();
    connection.setMicEnabled(true);
    audio.speak(4);
    audio.speak(2);
    connection.send({ type: 'mute', muted: true });
    connection.send({ type: 'text', text: 'hi' });
    const sent = FakeSocket.last.sent.map((d) => Array.from(new Uint8Array(d as ArrayBuffer)));
    expect(sent).toEqual([[4], [7]]);
  });

  it('fails without retrying when there is no WebSocket', async () => {
    const original = globalThis.WebSocket;
    vi.stubGlobal('WebSocket', undefined);
    try {
      await expect(webSocketVoiceTransport().connect(request().req)).rejects.toMatchObject({
        retryable: false,
      });
    } finally {
      vi.stubGlobal('WebSocket', original);
    }
  });
});

class FakeChannel extends EventTarget {
  label = '';
  readyState = 'connecting';
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
  }
}

/** A fake RTCPeerConnection: offers, answers and a data channel the test opens. */
class FakePeer extends EventTarget {
  static last: FakePeer;
  iceGatheringState = 'complete';
  connectionState = 'new';
  localDescription: { sdp: string } | null = null;
  remote: unknown;
  added: unknown[] = [];
  transceivers: unknown[] = [];
  channel = new FakeChannel();
  closed = false;

  constructor(readonly config: unknown) {
    super();
    FakePeer.last = this;
  }
  addTrack(track: unknown) {
    this.added.push(track);
  }
  addTransceiver(kind: string, init: unknown) {
    this.transceivers.push({ kind, init });
  }
  createDataChannel(label: string) {
    this.channel.label = label;
    return this.channel;
  }
  async createOffer() {
    return { type: 'offer', sdp: 'offer-sdp' };
  }
  async setLocalDescription(d: { sdp: string }) {
    this.localDescription = d;
  }
  async setRemoteDescription(d: unknown) {
    this.remote = d;
    setTimeout(() => {
      this.channel.readyState = 'open';
      this.channel.dispatchEvent(new Event('open'));
    }, 0);
  }
  close() {
    this.closed = true;
  }
}

function answerFetch(status = 200, body: unknown = { sdp: 'answer-sdp', type: 'answer' }) {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status }),
  );
}

const PC = FakePeer as unknown as typeof RTCPeerConnection;

describe('webRtcVoiceTransport', () => {
  it('posts the offer, applies the answer, and resolves when the data channel opens', async () => {
    const fetch = answerFetch();
    const track = { enabled: true };
    const mic = { getAudioTracks: () => [track] } as unknown as MediaStream;
    const { req, events } = request({
      url: 'https://agent.test/offer',
      microphone: mic,
      headers: { Authorization: 'Bearer t' },
    });
    const connection = await webRtcVoiceTransport({ RTCPeerConnection: PC, fetch }).connect(req);
    const peer = FakePeer.last;

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://agent.test/offer');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer t',
    });
    expect(JSON.parse(init?.body as string)).toEqual({ sdp: 'offer-sdp', type: 'offer' });
    expect(peer.remote).toEqual({ type: 'answer', sdp: 'answer-sdp' });
    expect(peer.added).toEqual([track]);
    expect(peer.channel.label).toBe('cognikit');

    connection.send({ type: 'start' });
    expect(peer.channel.sent).toEqual(['{"type":"start"}']);
    peer.channel.dispatchEvent(new MessageEvent('message', { data: '{"type":"ready"}' }));
    expect(events).toEqual([{ type: 'ready' }]);

    connection.setMicEnabled(false);
    expect(track.enabled).toBe(false);
  });

  it('receives only when there is no microphone', async () => {
    await webRtcVoiceTransport({ RTCPeerConnection: PC, fetch: answerFetch() }).connect(
      request({ url: 'https://agent.test/offer' }).req,
    );
    expect(FakePeer.last.transceivers).toEqual([
      { kind: 'audio', init: { direction: 'recvonly' } },
    ]);
  });

  it('rejects and closes when the backend refuses the offer', async () => {
    const connecting = webRtcVoiceTransport({
      RTCPeerConnection: PC,
      fetch: answerFetch(503, 'busy'),
    }).connect(request({ url: 'https://agent.test/offer' }).req);
    await expect(connecting).rejects.toMatchObject({ status: 503 });
    expect(FakePeer.last.closed).toBe(true);
  });

  it('reports the data channel closing as a drop', async () => {
    const { req, closes } = request({ url: 'https://agent.test/offer' });
    await webRtcVoiceTransport({ RTCPeerConnection: PC, fetch: answerFetch() }).connect(req);
    FakePeer.last.channel.close();
    expect(closes).toEqual(['The data channel closed']);
    expect(FakePeer.last.closed).toBe(true);
  });

  it('fails without retrying where WebRTC is missing', async () => {
    await expect(
      webRtcVoiceTransport({ fetch: answerFetch() }).connect(request({ url: 'https://x' }).req),
    ).rejects.toMatchObject({ retryable: false });
  });
});
