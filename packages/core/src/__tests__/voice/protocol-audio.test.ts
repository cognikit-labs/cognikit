import { describe, expect, it } from 'vitest';
import { createResampler, floatToPcm16, pcm16ToFloat } from '../../voice/audio.js';
import { decodeVoiceEvent, decodeVoiceMessage } from '../../voice/protocol.js';

describe('decodeVoiceEvent', () => {
  it('decodes every event type', () => {
    expect(decodeVoiceEvent({ type: 'ready', outputSampleRate: 16000 })).toEqual([
      { type: 'ready', outputSampleRate: 16000 },
    ]);
    expect(decodeVoiceEvent({ type: 'ready' })).toEqual([{ type: 'ready' }]);
    expect(decodeVoiceEvent({ type: 'user-transcript', text: 'hi', final: false })).toEqual([
      { type: 'user-transcript', text: 'hi', final: false },
    ]);
    expect(decodeVoiceEvent({ type: 'user-transcript', text: 'hi' })).toEqual([
      { type: 'user-transcript', text: 'hi', final: true },
    ]);
    expect(decodeVoiceEvent({ type: 'agent-transcript', text: 'Hello.' })).toEqual([
      { type: 'agent-transcript', text: 'Hello.' },
    ]);
    for (const type of [
      'agent-started-speaking',
      'agent-stopped-speaking',
      'user-started-speaking',
      'user-stopped-speaking',
      'interrupt',
    ]) {
      expect(decodeVoiceEvent({ type })).toEqual([{ type }]);
    }
    expect(
      decodeVoiceEvent({
        type: 'tool-call',
        toolCall: { id: 't1', function: { name: 'save', arguments: '{"a":1}' } },
      }),
    ).toEqual([
      {
        type: 'tool-call',
        toolCall: { id: 't1', type: 'function', function: { name: 'save', arguments: '{"a":1}' } },
      },
    ]);
    expect(decodeVoiceEvent({ type: 'message', data: { x: 1 } })).toEqual([
      { type: 'message', data: { x: 1 } },
    ]);
    expect(decodeVoiceEvent({ type: 'error', error: 'boom', code: 'X' })).toEqual([
      { type: 'error', error: 'boom', code: 'X' },
    ]);
    expect(decodeVoiceEvent({ type: 'end', reason: 'completed' })).toEqual([
      { type: 'end', reason: 'completed' },
    ]);
  });

  it('reports off-spec events as INVALID_EVENT, naming the field', () => {
    const [event] = decodeVoiceEvent({ type: 'agent-transcript' });
    expect(event).toMatchObject({ type: 'error', code: 'INVALID_EVENT' });
    expect(event?.type === 'error' && event.error).toContain('"text"');
    expect(decodeVoiceEvent({ type: 'tool-call', toolCall: { id: 't1' } })[0]).toMatchObject({
      code: 'INVALID_EVENT',
    });
    expect(decodeVoiceEvent([1])[0]).toMatchObject({ code: 'INVALID_EVENT' });
    expect(decodeVoiceEvent({ text: 'no type' })[0]).toMatchObject({ code: 'INVALID_EVENT' });
  });

  it('skips unknown types and keep-alives', () => {
    expect(decodeVoiceEvent({ type: 'keep-alive' })).toEqual([]);
    expect(decodeVoiceEvent({ type: 'something-new', x: 1 })).toEqual([]);
  });

  it('reports invalid JSON as PARSE_ERROR', () => {
    expect(decodeVoiceMessage('{nope')[0]).toMatchObject({ type: 'error', code: 'PARSE_ERROR' });
  });
});

describe('PCM16 conversion', () => {
  it('round-trips and clamps', () => {
    const pcm = floatToPcm16(Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -2]));
    expect(pcm.byteLength).toBe(14);
    const view = new DataView(pcm);
    expect(view.getInt16(6, true)).toBe(32767);
    expect(view.getInt16(8, true)).toBe(-32768);
    expect(view.getInt16(10, true)).toBe(32767);
    const back = pcm16ToFloat(pcm);
    expect(back[1]).toBeCloseTo(0.5, 3);
    expect(back[2]).toBeCloseTo(-0.5, 3);
  });

  it('ignores a trailing odd byte', () => {
    expect(pcm16ToFloat(new ArrayBuffer(5)).length).toBe(2);
  });
});

describe('createResampler', () => {
  const ramp = (n: number) => Float32Array.from({ length: n }, (_, i) => i / n);

  it('passes audio through at the same rate', () => {
    const input = ramp(10);
    expect(createResampler(16000, 16000)(input)).toBe(input);
  });

  it('downsamples 48 kHz to 16 kHz', () => {
    const out = createResampler(48000, 16000)(ramp(4800));
    expect(out.length).toBe(1600);
    expect(out[100]).toBeCloseTo(300 / 4800, 6);
  });

  it('gives the same signal whether fed whole or in chunks', () => {
    const input = ramp(4410);
    const whole = createResampler(44100, 16000)(input);
    const chunked = createResampler(44100, 16000);
    const parts: number[] = [];
    for (let i = 0; i < input.length; i += 128) parts.push(...chunked(input.subarray(i, i + 128)));
    expect(parts.length).toBe(whole.length);
    parts.forEach((v, i) => expect(v).toBeCloseTo(whole[i] as number, 6));
  });

  it('upsamples 16 kHz to 24 kHz (a sample between chunks comes with the next chunk)', () => {
    const resample = createResampler(16000, 24000);
    expect(resample(ramp(160)).length).toBe(239);
    expect(resample(ramp(160)).length).toBe(240);
  });
});
