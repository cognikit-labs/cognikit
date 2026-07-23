import { describe, expect, it } from 'vitest';
import { getTextContent } from '../content.js';
import type { ContentPart, Message } from '../types.js';

describe('getTextContent', () => {
  it('returns plain string content unchanged', () => {
    expect(getTextContent({ content: 'Hello world' })).toBe('Hello world');
  });

  it('concatenates text parts from a multi-modal content array', () => {
    const content: ContentPart[] = [
      { type: 'text', text: 'Hello' },
      { type: 'text', text: ' world' },
    ];
    expect(getTextContent({ content })).toBe('Hello world');
  });

  it('ignores non-text parts', () => {
    const content: ContentPart[] = [
      { type: 'text', text: 'Look at this: ' },
      { type: 'image', url: 'https://example.com/cat.png' },
      { type: 'text', text: 'a cat.' },
    ];
    expect(getTextContent({ content })).toBe('Look at this: a cat.');
  });

  it('returns an empty string for a content array with no text parts', () => {
    const content: ContentPart[] = [{ type: 'image', data: 'base64...', mimeType: 'image/png' }];
    expect(getTextContent({ content })).toBe('');
  });

  it('works with a full Message object', () => {
    const msg: Message = {
      id: '1',
      role: 'user',
      content: [
        { type: 'text', text: 'Describe this image' },
        { type: 'file', url: 'x' },
      ],
    };
    expect(getTextContent(msg)).toBe('Describe this image');
  });
});
