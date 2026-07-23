/**
 * Shared helpers for contract tests — replaying recorded (or hand-crafted,
 * pending-live-verification) fixture bytes through the real decoding
 * pipeline with no network access.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

const FIXTURES_DIR = path.join(import.meta.dirname, '../fixtures/recorded');

/** Read a recorded fixture's raw SSE bytes. */
export function loadFixture(provider: string, scenario: string): Uint8Array {
  const filePath = path.join(FIXTURES_DIR, provider, `${scenario}.raw.sse`);
  return new Uint8Array(readFileSync(filePath));
}

/** Wrap raw SSE bytes in a single-enqueue ReadableStream (no fragmentation). */
export function bytesToStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}
