/** Gemini stream → chunks. One event can hold several candidates, each with several parts. */

import type { CompletionUsage, FinishChunk, StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';

export function mapFinishReason(raw: string | undefined): FinishChunk['finishReason'] | null {
  switch (raw) {
    case 'STOP':
      return 'stop';
    case 'MAX_TOKENS':
      return 'length';
    case 'SAFETY':
      return 'content-filter';
    case 'RECITATION':
      return 'content-filter';
    default:
      return null;
  }
}

export function mapUsage(raw: unknown): CompletionUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, number>;
  const prompt = u.promptTokenCount ?? 0;
  const candidates = u.candidatesTokenCount ?? 0;
  const total = u.totalTokenCount ?? prompt + candidates;
  if (!prompt && !candidates && !total) return undefined;
  return { promptTokens: prompt, completionTokens: candidates, totalTokens: total };
}

function decodeCandidate(
  candidate: Record<string, unknown>,
  usage: CompletionUsage | undefined,
): { chunks: StreamChunk[]; finished: boolean } {
  const index = typeof candidate.index === 'number' ? candidate.index : undefined;
  const content = candidate.content as Record<string, unknown> | undefined;
  const parts = content?.parts as Array<Record<string, unknown>> | undefined;

  // The last event often carries text or a function call along with
  // `finishReason`: decode the parts first, then add the finish.
  const chunks: StreamChunk[] = [];
  let hasFunctionCall = false;

  if (parts) {
    let textContent = '';
    for (const part of parts) {
      if (typeof part.text === 'string') {
        textContent += part.text;
      }
    }
    if (textContent) {
      chunks.push({ type: 'text-delta', textDelta: textContent, index });
    }

    parts.forEach((part, partIndex) => {
      if (part.functionCall && typeof part.functionCall === 'object') {
        hasFunctionCall = true;
        const fc = part.functionCall as Record<string, unknown>;
        const name = String(fc.name ?? 'gemini-tool');
        chunks.push({
          type: 'tool-call',
          // Gemini has no call ids; this one is made up and only unique within the stream.
          toolCall: {
            id: `gemini-c${index ?? 0}-p${partIndex}-${name}`,
            type: 'function',
            function: { name, arguments: JSON.stringify(fc.args ?? {}) },
          },
          index,
        });
      }
    });
  }

  const mapped = mapFinishReason(candidate.finishReason as string | undefined);
  if (mapped) {
    // Gemini reports a function-call turn as plain `STOP`.
    const finishReason = mapped === 'stop' && hasFunctionCall ? 'tool-calls' : mapped;
    chunks.push({ type: 'finish', finishReason, usage, index });
    return { chunks, finished: true };
  }

  return { chunks, finished: false };
}

export function decodeGeminiChunk(event: SSEEvent): StreamChunk[] | null {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return null;
  }

  // Detect Gemini format by candidates array (and not OpenAI's object field)
  const candidates = payload.candidates as Array<Record<string, unknown>> | undefined;
  if (!candidates?.length) return null;
  if (payload.object === 'chat.completion.chunk') return null; // it's OpenAI

  const usage = mapUsage(payload.usageMetadata);
  const results: StreamChunk[] = [];
  let anyFinished = false;

  for (const candidate of candidates) {
    const { chunks, finished } = decodeCandidate(candidate, usage);
    results.push(...chunks);
    if (finished) anyFinished = true;
  }

  // A usage-only update: emit it once as a usage event.
  if (usage && !anyFinished && results.length === 0) {
    results.push({ type: 'metadata', metadata: { event: 'usage', usage } });
  }

  return results;
}
