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

describe('chatMachine — multi-turn and tool calls (regressions)', () => {
  const user1 = { id: 'u1', role: 'user' as const, content: 'Hi' };

  it('stays alive after DONE and supports a second turn on the same actor', () => {
    const actor = createActor(chatMachine).start();
    actor.send({ type: 'SEND', messages: [user1] });
    actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: 'Hello!' } });
    actor.send({ type: 'DONE' });

    expect(actor.getSnapshot().value).toBe('done');
    expect(actor.getSnapshot().status).toBe('active');
    const afterFirst = actor.getSnapshot().context.messages;
    expect(afterFirst).toHaveLength(2);
    expect(afterFirst[1]).toEqual(
      expect.objectContaining({ role: 'assistant', content: 'Hello!' }),
    );

    const user2 = { id: 'u2', role: 'user' as const, content: 'Again' };
    actor.send({ type: 'SEND', messages: [...afterFirst, user2] });
    expect(actor.getSnapshot().value).toBe('connecting');
    expect(actor.getSnapshot().context.streamBuffer).toBe('');
    actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: 'Hi again' } });
    actor.send({ type: 'DONE' });
    expect(actor.getSnapshot().context.messages.map((m) => m.content)).toEqual([
      'Hi',
      'Hello!',
      'Again',
      'Hi again',
    ]);
  });

  it('RESET works from done and aborted', () => {
    const actor = createActor(chatMachine).start();
    actor.send({ type: 'SEND', messages: [user1] });
    actor.send({ type: 'DONE' });
    actor.send({ type: 'RESET' });
    expect(actor.getSnapshot().value).toBe('idle');
    expect(actor.getSnapshot().context.messages).toEqual([]);

    actor.send({ type: 'SEND', messages: [user1] });
    actor.send({ type: 'ABORT' });
    expect(actor.getSnapshot().value).toBe('aborted');
    actor.send({ type: 'RESET' });
    expect(actor.getSnapshot().value).toBe('idle');
  });

  it('commits assembled tool calls, reasoning with signature, and usage on DONE', () => {
    const actor = createActor(chatMachine).start();
    actor.send({ type: 'SEND', messages: [user1] });
    const chunks = [
      { type: 'reasoning-delta', textDelta: 'Need weather.' },
      { type: 'reasoning-delta', textDelta: '', signature: 'sig-1' },
      {
        type: 'tool-call',
        toolCall: { id: 't1', type: 'function', function: { name: 'get_weather', arguments: '' } },
      },
      { type: 'tool-call-delta', toolCallId: 't1', delta: '{"city":"Paris"}' },
      { type: 'finish', finishReason: 'tool-calls' },
      {
        type: 'metadata',
        metadata: {
          event: 'usage',
          usage: { promptTokens: 3, completionTokens: 4, totalTokens: 7 },
        },
      },
    ] as const;
    for (const chunk of chunks) actor.send({ type: 'CHUNK', chunk });
    actor.send({ type: 'DONE' });

    const { context } = actor.getSnapshot();
    expect(context.usage).toEqual({ promptTokens: 3, completionTokens: 4, totalTokens: 7 });
    const reply = context.messages[1];
    expect(reply.toolCalls).toEqual([
      {
        id: 't1',
        type: 'function',
        function: { name: 'get_weather', arguments: '{"city":"Paris"}' },
      },
    ]);
    expect(reply.reasoning).toEqual([{ text: 'Need weather.', signature: 'sig-1' }]);
  });

  it('RETRY clears the partial response but keeps the messages', () => {
    const actor = createActor(chatMachine).start();
    actor.send({ type: 'SEND', messages: [user1] });
    actor.send({ type: 'CHUNK', chunk: { type: 'text-delta', textDelta: 'partial' } });
    actor.send({ type: 'ERROR', error: 'boom' });
    actor.send({ type: 'RETRY' });

    const { context } = actor.getSnapshot();
    expect(actor.getSnapshot().value).toBe('connecting');
    expect(context.streamBuffer).toBe('');
    expect(context.error).toBeNull();
    expect(context.messages).toEqual([user1]);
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
