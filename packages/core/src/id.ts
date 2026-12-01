/**
 * Internal id generator.
 *
 * `crypto.randomUUID()` only exists in secure contexts (HTTPS or localhost),
 * so calling it directly throws on a plain-HTTP intranet page. Fall back to
 * a random id built from `crypto.getRandomValues()` (available everywhere)
 * or, as a last resort, `Math.random()`. These ids only need to be unique
 * within a conversation, not cryptographically strong.
 *
 * Internal — not exported from the package entry point.
 */
export function generateId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
