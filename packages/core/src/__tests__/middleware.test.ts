import { describe, expect, it, vi } from 'vitest';
import {
  applyChunkMiddleware,
  applyErrorMiddleware,
  applyRequestMiddleware,
  authMiddleware,
  debugMiddleware,
} from '../middleware.js';
import type { RequestContext, StreamMiddleware } from '../middleware.js';
import type { ErrorChunk, TextDeltaChunk } from '../types.js';

describe('applyRequestMiddleware', () => {
  it('passes through without middleware', () => {
    const ctx: RequestContext = {
      url: 'https://api.example.com/chat',
      init: { method: 'POST' },
      body: { messages: [] },
    };
    const result = applyRequestMiddleware([], ctx);
    expect(result).toBe(ctx);
  });

  it('applies a single middleware transform', () => {
    const mw: StreamMiddleware = {
      name: 'test',
      transformRequest() {
        return { init: { headers: { 'X-Custom': 'value' } } };
      },
    };
    const result = applyRequestMiddleware([mw], {
      url: 'https://api.example.com',
      init: { method: 'POST' },
      body: {},
    });
    expect(result.init.headers).toEqual({ 'X-Custom': 'value' });
  });

  it('chains multiple middleware', () => {
    const mw1: StreamMiddleware = {
      name: 'first',
      transformRequest() {
        return { init: { headers: { 'X-First': '1' } } };
      },
    };
    const mw2: StreamMiddleware = {
      name: 'second',
      transformRequest(ctx) {
        return {
          init: {
            headers: { ...ctx.init.headers, 'X-Second': '2' },
          },
        };
      },
    };
    const result = applyRequestMiddleware([mw1, mw2], {
      url: 'https://api.example.com',
      init: { method: 'POST' },
      body: {},
    });
    expect(result.init.headers).toEqual({ 'X-First': '1', 'X-Second': '2' });
  });

  it('middleware can override URL', () => {
    const mw: StreamMiddleware = {
      name: 'rewrite',
      transformRequest() {
        return { url: 'https://new.example.com/chat' };
      },
    };
    const result = applyRequestMiddleware([mw], {
      url: 'https://old.example.com',
      init: { method: 'POST' },
      body: {},
    });
    expect(result.url).toBe('https://new.example.com/chat');
  });
});

describe('applyChunkMiddleware', () => {
  it('passes through without middleware', () => {
    const chunk: TextDeltaChunk = { type: 'text-delta', textDelta: 'hello' };
    expect(applyChunkMiddleware([], chunk)).toBe(chunk);
  });

  it('transforms a chunk', () => {
    const mw: StreamMiddleware = {
      name: 'uppercase',
      transformChunk(chunk) {
        if (chunk.type === 'text-delta') {
          return { ...chunk, textDelta: chunk.textDelta.toUpperCase() };
        }
      },
    };
    const result = applyChunkMiddleware([mw], {
      type: 'text-delta',
      textDelta: 'hello',
    });
    expect((result as TextDeltaChunk).textDelta).toBe('HELLO');
  });

  it('filters out a chunk by returning null', () => {
    const mw: StreamMiddleware = {
      name: 'filter-metadata',
      transformChunk(chunk) {
        if (chunk.type === 'metadata') return null;
      },
    };
    const result = applyChunkMiddleware([mw], {
      type: 'metadata',
      metadata: { secret: 'value' },
    });
    expect(result).toBeNull();
  });

  it('chains multiple chunk transforms', () => {
    const mw1: StreamMiddleware = {
      name: 'append-a',
      transformChunk(chunk) {
        if (chunk.type === 'text-delta') {
          return { ...chunk, textDelta: `${chunk.textDelta}A` };
        }
      },
    };
    const mw2: StreamMiddleware = {
      name: 'append-b',
      transformChunk(chunk) {
        if (chunk.type === 'text-delta') {
          return { ...chunk, textDelta: `${chunk.textDelta}B` };
        }
      },
    };
    const result = applyChunkMiddleware([mw1, mw2], { type: 'text-delta', textDelta: 'X' });
    expect((result as TextDeltaChunk).textDelta).toBe('XAB');
  });
});

describe('applyErrorMiddleware', () => {
  it('returns null if no middleware handles the error', () => {
    expect(applyErrorMiddleware([], new Error('test'))).toBeNull();
  });

  it('returns recovery chunk from middleware', () => {
    const mw: StreamMiddleware = {
      name: 'recover',
      onError() {
        return {
          type: 'error',
          error: 'Recovered gracefully',
          code: 'RECOVERED',
        };
      },
    };
    const result = applyErrorMiddleware([mw], new Error('boom'));
    expect(result).not.toBeNull();
    expect((result as ErrorChunk).error).toBe('Recovered gracefully');
  });
});

describe('authMiddleware', () => {
  it('adds Bearer prefix', () => {
    const mw = authMiddleware('my-token');
    const result = applyRequestMiddleware([mw], {
      url: 'https://api.example.com',
      init: { method: 'POST' },
      body: {},
    });
    expect(result.init.headers).toEqual({
      Authorization: 'Bearer my-token',
    });
  });

  it('does not double Bearer prefix', () => {
    const mw = authMiddleware('Bearer existing-token');
    const result = applyRequestMiddleware([mw], {
      url: 'https://api.example.com',
      init: { method: 'POST' },
      body: {},
    });
    expect(result.init.headers).toEqual({
      Authorization: 'Bearer existing-token',
    });
  });

  it('preserves existing headers when adding auth', () => {
    const mw = authMiddleware('my-token');
    const result = applyRequestMiddleware([mw], {
      url: 'https://api.example.com',
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      },
      body: {},
    });
    expect(result.init.headers).toEqual({
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: 'Bearer my-token',
    });
  });
});

describe('debugMiddleware', () => {
  it('returns a named middleware', () => {
    const mw = debugMiddleware();
    expect(mw.name).toBe('debug');
  });

  it('accepts custom prefix', () => {
    const mw = debugMiddleware('[Test]');
    expect(mw.name).toBe('debug');
  });

  it('logs error chunks via console.warn', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mw = debugMiddleware('[Test]');
    mw.transformChunk?.({ type: 'error', error: 'boom', code: 'FAIL' });
    expect(warnSpy).toHaveBeenCalledWith('[Test] error:', 'boom');
    warnSpy.mockRestore();
  });

  it('logs finish chunks via console.info', () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const mw = debugMiddleware('[Test]');
    mw.transformChunk?.({ type: 'finish', finishReason: 'stop' });
    expect(infoSpy).toHaveBeenCalledWith('[Test] finished:', 'stop');
    infoSpy.mockRestore();
  });

  it('does not log for other chunk types', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const mw = debugMiddleware('[Test]');
    mw.transformChunk?.({ type: 'text-delta', textDelta: 'hi' });
    expect(warnSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
    infoSpy.mockRestore();
  });

  it('logs pipeline errors via console.error', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mw = debugMiddleware('[Test]');
    mw.onError?.(new Error('pipeline broke'));
    expect(errorSpy).toHaveBeenCalledWith('[Test] pipeline error:', 'pipeline broke');
    errorSpy.mockRestore();
  });
});
