/**
 * Google Gemini API stream adapter.
 *
 * Gemini returns SSE events where each data line is a JSON object
 * with a `candidates` array. Each candidate contains `content.parts[]`
 * with text or other content types.
 */

import type { CompletionUsage, FinishChunk, StreamChunk } from '../../types.js';
import type { SSEEvent } from '../sse-parser.js';

function mapFinishReason(raw: string | undefined): FinishChunk['finishReason'] | null {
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

function mapUsage(raw: unknown): CompletionUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, number>;
  const prompt = u.promptTokenCount ?? 0;
  const candidates = u.candidatesTokenCount ?? 0;
  const total = u.totalTokenCount ?? prompt + candidates;
  if (!prompt && !candidates && !total) return undefined;
  return { promptTokens: prompt, completionTokens: candidates, totalTokens: total };
}

export function decodeGeminiChunk(event: SSEEvent): StreamChunk | null {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return null;
  }

  // Detect Gemni format by candidates array (and not OpenAI's object field)
  const candidates = payload.candidates as Array<Record<string, unknown>> | undefined;
  if (!candidates?.length) return null;
  if (payload.object === 'chat.completion.chunk') return null; // it's OpenAI

  const candidate = candidates[0];
  const content = candidate.content as Record<string, unknown> | undefined;
  const parts = content?.parts as Array<Record<string, unknown>> | undefined;

  // Check finish reason first — terminal chunk with text+finish
  const finishReason = mapFinishReason(candidate.finishReason as string | undefined);
  const usage = mapUsage(payload.usageMetadata);

  if (finishReason) {
    return { type: 'finish', finishReason, usage };
  }

  // Usage-only chunk (some responses send usage separately)
  if (usage) {
    return { type: 'metadata', metadata: { event: 'usage', usage } };
  }

  // Text content
  if (parts) {
    let textContent = '';

    for (const part of parts) {
      if (typeof part.text === 'string') {
        textContent += part.text;
      }
    }

    if (textContent) {
      return { type: 'text-delta', textDelta: textContent };
    }
  }

  // Tool calls
  if (parts) {
    for (const part of parts) {
      if (part.functionCall && typeof part.functionCall === 'object') {
        const fc = part.functionCall as Record<string, unknown>;
        return {
          type: 'tool-call',
          toolCall: {
            id: String(fc.name ?? 'gemini-tool'),
            type: 'function',
            function: {
              name: String(fc.name ?? ''),
              arguments: JSON.stringify(fc.args ?? {}),
            },
          },
        };
      }
    }
  }

  return null;
}
