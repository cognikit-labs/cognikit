import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as reactEntry from '../../react/index.js';
import { useChat } from '../../react/index.js';

// Browser behavior (streaming updates, stop, tools) is covered by the chat
// store tests and the reference-backend end-to-end tests; these check the
// hook itself renders, including during server-side rendering.

describe('useChat', () => {
  it('renders on the server with its initial state', () => {
    function Chat() {
      const { messages, status, error } = useChat({
        api: '/api/chat',
        initialMessages: [{ id: '1', role: 'user', content: 'Hello from history' }],
      });
      return createElement(
        'p',
        null,
        `${status}|${error}|${messages.map((m) => m.content).join(',')}`,
      );
    }
    expect(renderToString(createElement(Chat))).toBe('<p>idle|null|Hello from history</p>');
  });

  it('exposes the actions', () => {
    let helpers: ReturnType<typeof useChat> | undefined;
    function Probe() {
      helpers = useChat({ api: '/api/chat' });
      return null;
    }
    renderToString(createElement(Probe));
    expect(Object.keys(helpers ?? {}).sort()).toEqual(
      [
        'addToolResult',
        'error',
        'messages',
        'pendingToolCalls',
        'reset',
        'retry',
        'send',
        'setMessages',
        'status',
        'stop',
        'usage',
      ].sort(),
    );
  });

  it('the react entry exports only the hooks at runtime', () => {
    expect(Object.keys(reactEntry).sort()).toEqual(['useChat', 'useVoice']);
  });
});
