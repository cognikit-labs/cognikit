/**
 * Pure helpers for folding stream chunks into a final assistant message.
 *
 * Shared by `runChat()` (pipeline.ts) and `chatMachine` (state/chat-machine.ts)
 * so both build tool calls, reasoning blocks and usage the same way. Each
 * helper returns a new value and never mutates its input, which keeps them
 * safe to use inside XState `assign` actions.
 *
 * Internal — not exported from the package entry point.
 */

import type { CompletionUsage, StreamChunk, ToolCall } from '../types.js';

/** A reasoning block; the last one stays open until a signature closes it. */
export interface ReasoningBlock {
  text: string;
  signature?: string;
}

/**
 * Fold a `tool-call` or `tool-call-delta` chunk into the list of tool calls.
 * Other chunk types return the list unchanged.
 *
 * - `tool-call` adds a new call (or, if the id is already known, fills in
 *   its name and appends any arguments it carries).
 * - `tool-call-delta` appends its partial JSON to the matching call's
 *   arguments. A delta for an unknown id starts a placeholder call so no
 *   argument text is lost.
 */
export function accumulateToolCall(toolCalls: ToolCall[], chunk: StreamChunk): ToolCall[] {
  if (chunk.type === 'tool-call') {
    const { toolCall } = chunk;
    const i = toolCalls.findIndex((tc) => tc.id === toolCall.id);
    if (i === -1) {
      return [...toolCalls, { ...toolCall, function: { ...toolCall.function } }];
    }
    const existing = toolCalls[i];
    const merged: ToolCall = {
      ...existing,
      function: {
        name: existing.function.name || toolCall.function.name,
        arguments: existing.function.arguments + toolCall.function.arguments,
      },
    };
    return toolCalls.map((tc, j) => (j === i ? merged : tc));
  }

  if (chunk.type === 'tool-call-delta') {
    const i = toolCalls.findIndex((tc) => tc.id === chunk.toolCallId);
    if (i === -1) {
      return [
        ...toolCalls,
        {
          id: chunk.toolCallId,
          type: 'function',
          function: { name: '', arguments: chunk.delta },
        },
      ];
    }
    return toolCalls.map((tc, j) =>
      j === i
        ? { ...tc, function: { ...tc.function, arguments: tc.function.arguments + chunk.delta } }
        : tc,
    );
  }

  return toolCalls;
}

/**
 * Normalize assembled tool calls for the final message: a call that
 * received no argument text at all gets `"{}"`, so `JSON.parse` on
 * `function.arguments` always works for argument-less tools.
 */
export function finalizeToolCalls(toolCalls: ToolCall[]): ToolCall[] {
  return toolCalls.map((tc) =>
    tc.function.arguments === '' ? { ...tc, function: { ...tc.function, arguments: '{}' } } : tc,
  );
}

/**
 * Fold a `reasoning-delta` chunk into the list of reasoning blocks. Text is
 * appended to the last block while it has no signature; a chunk carrying a
 * `signature` closes the current block (Anthropic's `signature_delta`), and
 * the next text starts a new one. Other chunk types return the list unchanged.
 */
export function accumulateReasoning(
  blocks: ReasoningBlock[],
  chunk: StreamChunk,
): ReasoningBlock[] {
  if (chunk.type !== 'reasoning-delta') return blocks;

  const last = blocks[blocks.length - 1];
  const lastOpen = last !== undefined && last.signature === undefined;

  if (chunk.signature) {
    if (lastOpen) {
      return [
        ...blocks.slice(0, -1),
        { text: last.text + chunk.textDelta, signature: chunk.signature },
      ];
    }
    return [...blocks, { text: chunk.textDelta, signature: chunk.signature }];
  }

  if (!chunk.textDelta) return blocks;
  if (lastOpen) {
    return [...blocks.slice(0, -1), { text: last.text + chunk.textDelta }];
  }
  return [...blocks, { text: chunk.textDelta }];
}

/**
 * Usage reported by a chunk, if any: a `finish` chunk's `usage`, or a
 * `metadata` chunk tagged `event: 'usage'` (OpenAI's `include_usage` final
 * event, Gemini's interim usage updates).
 */
export function usageFromChunk(chunk: StreamChunk): CompletionUsage | undefined {
  if (chunk.type === 'finish') return chunk.usage;
  if (chunk.type === 'metadata' && chunk.metadata.event === 'usage') {
    return chunk.metadata.usage as CompletionUsage | undefined;
  }
  return undefined;
}
