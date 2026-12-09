import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { useVoice } from '../../react/index.js';

// Call behavior is covered by the voice session tests and the reference-backend
// end-to-end tests; these check the hook itself renders, including on the server.

describe('useVoice', () => {
  it('renders on the server without connecting', () => {
    function Voice() {
      const { status, micEnabled, transcript } = useVoice({
        url: 'wss://agent.test/voice',
        micMode: 'push-to-talk',
      });
      return createElement('p', null, `${status}|${micEnabled}|${transcript.length}`);
    }
    expect(renderToString(createElement(Voice))).toBe('<p>idle|false|0</p>');
  });

  it('exposes the state and actions', () => {
    let helpers: ReturnType<typeof useVoice> | undefined;
    function Probe() {
      helpers = useVoice({ url: 'wss://agent.test/voice' });
      return null;
    }
    renderToString(createElement(Probe));
    expect(Object.keys(helpers ?? {}).sort()).toEqual(
      [
        'addToolResult',
        'agentState',
        'connect',
        'disconnect',
        'end',
        'error',
        'micEnabled',
        'pendingToolCalls',
        'sendMessage',
        'sendText',
        'setMicEnabled',
        'status',
        'transcript',
      ].sort(),
    );
  });
});
