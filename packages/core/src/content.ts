/**
 * Helpers for working with `Message.content`, which can be plain text or
 * an array of multi-modal `ContentPart`s.
 */

import type { Message } from './types.js';

/**
 * Extract just the text from a message's content, concatenating all `text`
 * parts if `content` is a multi-modal array. Non-text parts (images, files)
 * are ignored.
 *
 * @example
 * ```ts
 * getTextContent({ content: 'Hello' }); // 'Hello'
 * getTextContent({ content: [{ type: 'text', text: 'Hello' }, { type: 'image', url: '...' }] }); // 'Hello'
 * ```
 */
export function getTextContent(msg: Pick<Message, 'content'>): string {
  if (typeof msg.content === 'string') {
    return msg.content;
  }
  return msg.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('');
}
