import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import { chatMachine } from '../state/chat-machine.js';
import { streamMachine } from '../state/stream-machine.js';

describe('chatMachine', () => {
  it('starts in idle state', () => {
    const actor = createActor(chatMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('idle');
  });

  it('transitions from idle to connecting on SEND', () => {
    const actor = createActor(chatMachine);
    actor.start();
    actor.send({
      type: 'SEND',
      messages: [{ id: '1', role: 'user', content: 'Hi' }],
    });
    expect(actor.getSnapshot().value).toBe('connecting');
  });

  it('transitions from connecting to streaming on CHUNK', () => {
    const actor = createActor(chatMachine);
    actor.start();
    actor.send({ type: 'SEND', messages: [{ id: '1', role: 'user', content: 'Hi' }] });
    actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: 'Hello' } });
    expect(actor.getSnapshot().value).toBe('streaming');
  });

  it('transition from connecting to error on ERROR', () => {
    const actor = createActor(chatMachine);
    actor.start();
    actor.send({ type: 'SEND', messages: [{ id: '1', role: 'user', content: 'Hi' }] });
    actor.send({ type: 'ERROR', error: 'Network failure' });
    expect(actor.getSnapshot().value).toBe('error');
    expect(actor.getSnapshot().context.error).toBe('Network failure');
  });

  it('transitions from error back to connecting on RETRY', () => {
    const actor = createActor(chatMachine);
    actor.start();
    actor.send({ type: 'SEND', messages: [] });
    actor.send({ type: 'ERROR', error: 'fail' });
    actor.send({ type: 'RETRY' });
    expect(actor.getSnapshot().value).toBe('connecting');
    expect(actor.getSnapshot().context.error).toBeNull();
  });

  it('accumulates text-delta chunks in streamBuffer', () => {
    const actor = createActor(chatMachine);
    actor.start();
    actor.send({ type: 'SEND', messages: [{ id: '1', role: 'user', content: 'Hi' }] });
    actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: 'Hello' } });
    actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: ' world' } });
    expect(actor.getSnapshot().context.streamBuffer).toBe('Hello world');
  });

  it('accumulates reasoning-delta chunks in reasoningBuffer', () => {
    const actor = createActor(chatMachine);
    actor.start();
    actor.send({ type: 'SEND', messages: [{ id: '1', role: 'user', content: 'Hi' }] });
    actor.send({ type: 'CHUNK', chunk: { type: 'reasoning-delta', textDelta: 'Let me ' } });
    actor.send({ type: 'CHUNK', chunk: { type: 'reasoning-delta', textDelta: 'think.' } });
    expect(actor.getSnapshot().context.reasoningBuffer).toBe('Let me think.');
  });

  it('RESET returns to idle from any final state', () => {
    const actor = createActor(chatMachine);
    actor.start();
    actor.send({ type: 'SEND', messages: [] });
    actor.send({ type: 'ERROR', error: 'fail' });
    actor.send({ type: 'RESET' });
    expect(actor.getSnapshot().value).toBe('idle');
    expect(actor.getSnapshot().context.messages).toEqual([]);
  });
});

describe('streamMachine', () => {
  it('starts in idle', () => {
    const actor = createActor(streamMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('idle');
  });

  it('transitions idle → connecting on START', () => {
    const actor = createActor(streamMachine);
    actor.start();
    actor.send({ type: 'START', streamId: 's1' });
    expect(actor.getSnapshot().value).toBe('connecting');
    expect(actor.getSnapshot().context.streamId).toBe('s1');
  });

  it('counts chunks', () => {
    const actor = createActor(streamMachine);
    actor.start();
    actor.send({ type: 'START', streamId: 's1' });
    actor.send({ type: 'CHUNK' });
    actor.send({ type: 'CHUNK' });
    actor.send({ type: 'CHUNK' });
    expect(actor.getSnapshot().context.chunkCount).toBe(3);
  });

  it('transitions to done on COMPLETE', () => {
    const actor = createActor(streamMachine);
    actor.start();
    actor.send({ type: 'START', streamId: 's1' });
    actor.send({ type: 'COMPLETE' });
    expect(actor.getSnapshot().value).toBe('done');
  });

  it('RESET returns to idle', () => {
    const actor = createActor(streamMachine);
    actor.start();
    actor.send({ type: 'START', streamId: 's1' });
    actor.send({ type: 'COMPLETE' });
    actor.send({ type: 'RESET' });
    expect(actor.getSnapshot().value).toBe('idle');
    expect(actor.getSnapshot().context.chunkCount).toBe(0);
  });
});
