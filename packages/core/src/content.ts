import type { Message } from './types.js';

/**
 * The text of a message, ignoring images and files.
 *
 * @example
 * getTextContent({ content: [{ type: 'text', text: 'Hi' }, { type: 'image', url }] }); // 'Hi'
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
