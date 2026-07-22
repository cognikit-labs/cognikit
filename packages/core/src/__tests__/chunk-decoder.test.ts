import { describe, expect, it } from 'vitest';
import { collectStreamChunks } from '../stream/chunk-decoder.js';
import type {
  ErrorChunk,
  FinishChunk,
  MetadataChunk,
  TextDeltaChunk,
  ToolCallChunk,
  ToolCallDeltaChunk,
} from '../types.js';

/**
 * Helper: create a ReadableStream from an array of SSE-formatted strings.
 */
function chunksToStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const data = chunks.map((c) => `${c}\n\n`).join('');
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(data));
      controller.close();
    },
  });
}

// ---------------------------------------------------------------------------
// Basic chunk decoding
// ---------------------------------------------------------------------------

describe('readStreamChunks', () => {
  it('decodes text-delta chunks', async () => {
    const stream = chunksToStream([
      'data: {"type":"text-delta","textDelta":"Hello"}',
      'data: {"type":"text-delta","textDelta":" World"}',
      'data: {"type":"text-delta","textDelta":"!"}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(3);
    expect((chunks[0] as TextDeltaChunk).textDelta).toBe('Hello');
    expect((chunks[1] as TextDeltaChunk).textDelta).toBe(' World');
    expect((chunks[2] as TextDeltaChunk).textDelta).toBe('!');
  });

  it('decodes a finish chunk with usage', async () => {
    const stream = chunksToStream([
      'data: {"type":"finish","finishReason":"stop","usage":{"promptTokens":10,"completionTokens":5,"totalTokens":15}}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    const finish = chunks[0] as FinishChunk;
    expect(finish.type).toBe('finish');
    expect(finish.finishReason).toBe('stop');
    expect(finish.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
  });

  it('decodes an error chunk', async () => {
    const stream = chunksToStream([
      'data: {"type":"error","error":"Rate limit exceeded","code":"RATE_LIMIT"}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    const error = chunks[0] as ErrorChunk;
    expect(error.type).toBe('error');
    expect(error.error).toBe('Rate limit exceeded');
    expect(error.code).toBe('RATE_LIMIT');
  });

  it('decodes a tool-call chunk', async () => {
    const stream = chunksToStream([
      'data: {"type":"tool-call","toolCall":{"id":"tc-1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":\\"London\\"}"}}}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    const tc = chunks[0] as ToolCallChunk;
    expect(tc.type).toBe('tool-call');
    expect(tc.toolCall.id).toBe('tc-1');
    expect(tc.toolCall.function.name).toBe('get_weather');
    // Arguments should be a JSON string
    const args = JSON.parse(tc.toolCall.function.arguments);
    expect(args).toEqual({ city: 'London' });
  });

  it('decodes tool-call-delta chunks', async () => {
    const stream = chunksToStream([
      'data: {"type":"tool-call-delta","toolCallId":"tc-2","delta":"{\\"cit"}',
      'data: {"type":"tool-call-delta","toolCallId":"tc-2","delta":"y\\":\\"Paris\\"}"}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(2);
    const d1 = chunks[0] as ToolCallDeltaChunk;
    const d2 = chunks[1] as ToolCallDeltaChunk;
    expect(d1.toolCallId).toBe('tc-2');
    expect(d2.toolCallId).toBe('tc-2');
    expect(d1.delta + d2.delta).toBe('{"city":"Paris"}');
  });

  it('decodes metadata chunks', async () => {
    const stream = chunksToStream([
      'data: {"type":"metadata","metadata":{"model":"gpt-4o","provider":"openai"}}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    const meta = chunks[0] as MetadataChunk;
    expect(meta.type).toBe('metadata');
    expect(meta.metadata).toEqual({ model: 'gpt-4o', provider: 'openai' });
  });
});

// ---------------------------------------------------------------------------
// Mixed stream — realistic scenario
// ---------------------------------------------------------------------------

describe('readStreamChunks — mixed realistic stream', () => {
  it('decodes a complete chat + tool call + finish stream', async () => {
    const stream = chunksToStream([
      // Text response
      'data: {"type":"text-delta","textDelta":"Let me check the weather."}',
      // Tool call
      'data: {"type":"tool-call","toolCall":{"id":"tc-1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":\\"London\\"}"}}}',
      // Tool result (fed back from client execution)
      'data: {"type":"tool-result","toolResult":{"toolCallId":"tc-1","toolName":"get_weather","result":{"temp":22}}}',
      // More text
      'data: {"type":"text-delta","textDelta":"The weather in London is 22°C."}',
      // Finish
      'data: {"type":"finish","finishReason":"stop","usage":{"promptTokens":50,"completionTokens":20,"totalTokens":70}}',
    ]);

    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(5);

    // Verify each chunk type
    const types = chunks.map((c) => c.type);
    expect(types).toEqual(['text-delta', 'tool-call', 'tool-result', 'text-delta', 'finish']);

    // Verify tool call details
    const toolCall = chunks[1] as ToolCallChunk;
    expect(toolCall.toolCall.function.name).toBe('get_weather');

    // Verify finish with usage
    const finish = chunks[4] as FinishChunk;
    expect(finish.finishReason).toBe('stop');
  });
});

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

describe('readStreamChunks — error handling', () => {
  it('yields error chunk for invalid JSON', async () => {
    const stream = chunksToStream(['data: not-valid-json']);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    const error = chunks[0] as ErrorChunk;
    expect(error.type).toBe('error');
    expect(error.code).toBe('PARSE_ERROR');
  });

  it('yields error chunk for missing type field', async () => {
    const stream = chunksToStream(['data: {"textDelta":"missing type field"}']);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    const error = chunks[0] as ErrorChunk;
    expect(error.type).toBe('error');
    expect(error.code).toBe('UNKNOWN_FORMAT');
  });

  it('yields error chunk for unknown type', async () => {
    const stream = chunksToStream(['data: {"type":"unknown-event-kind","payload":{}}']);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    const error = chunks[0] as ErrorChunk;
    expect(error.type).toBe('error');
    expect(error.code).toBe('UNKNOWN_FORMAT');
  });

  it('continues after an error (does not crash the stream)', async () => {
    const stream = chunksToStream([
      'data: {"type":"text-delta","textDelta":"Before error"}',
      'data: invalid-json-here',
      'data: {"type":"text-delta","textDelta":"After error"}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(3);
    expect(chunks[0].type).toBe('text-delta');
    expect(chunks[1].type).toBe('error');
    expect(chunks[2].type).toBe('text-delta');
  });
});

// ---------------------------------------------------------------------------
// OpenAI format auto-detection
// ---------------------------------------------------------------------------

describe('readStreamChunks — OpenAI format', () => {
  it('auto-detects and decodes OpenAI text-delta stream', async () => {
    const stream = chunksToStream([
      'data: {"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"Hello"},"finish_reason":null}]}',
      'data: {"id":"chatcmpl-2","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":" World"},"finish_reason":null}]}',
      'data: [DONE]',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(3);
    expect(chunks[0].type).toBe('text-delta');
    expect((chunks[0] as TextDeltaChunk).textDelta).toBe('Hello');
    expect(chunks[1].type).toBe('text-delta');
    expect(chunks[2].type).toBe('finish');
    expect((chunks[2] as FinishChunk).finishReason).toBe('stop');
  });

  it('auto-detects and decodes OpenAI error', async () => {
    const stream = chunksToStream([
      'data: {"error":{"message":"Rate limit exceeded","type":"rate_limit"}}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(1);
    expect(chunks[0].type).toBe('error');
    expect((chunks[0] as ErrorChunk).error).toBe('Rate limit exceeded');
  });

  it('auto-detects and decodes OpenAI finish with usage', async () => {
    const stream = chunksToStream([
      'data: {"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"Hi"},"finish_reason":null}]}',
      'data: {"id":"2","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(2);
    expect(chunks[0].type).toBe('text-delta');
    expect((chunks[1] as FinishChunk).finishReason).toBe('stop');
    expect((chunks[1] as FinishChunk).usage?.totalTokens).toBe(2);
  });

  it('maps role announcement to metadata chunk', async () => {
    const stream = chunksToStream([
      'data: {"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]}',
      'data: {"id":"2","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"Hi"},"finish_reason":null}]}',
      'data: [DONE]',
    ]);
    const chunks = await collectStreamChunks(stream);

    expect(chunks).toHaveLength(3);
    expect(chunks[0].type).toBe('metadata');
    expect(chunks[1].type).toBe('text-delta');
    expect((chunks[1] as TextDeltaChunk).textDelta).toBe('Hi');
    expect(chunks[2].type).toBe('finish');
  });
});
