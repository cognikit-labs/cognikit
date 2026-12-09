import type { Message, StreamMiddleware, ToolCall } from '@cognikit/core';
import { useChat } from '@cognikit/core/react';
import { type FormEvent, useState } from 'react';
import { VoiceDemo } from './Voice';

/** Reference-backend scenarios (apps/reference-backend). */
const SCENARIOS = [
  { id: 'echo', hint: 'Streams your message back' },
  { id: 'tools', hint: 'Calls get_weather, then answers with the result' },
  { id: 'reasoning', hint: 'Reasoning first, then the answer' },
  { id: 'slow', hint: 'Ten seconds of output - try Stop' },
  { id: 'flaky', hint: 'First request fails (503, or a dropped socket); the retry succeeds' },
  { id: 'keepalive', hint: 'Long pause with keep-alive comments' },
  { id: 'stall', hint: 'Goes silent; the timeout ends it' },
  { id: 'error', hint: 'Backend sends an error mid-reply' },
  { id: 'invalid', hint: 'Backend breaks the protocol' },
] as const;

const TIMEOUT_MS = 3000;

/** The backend URL for a transport. A ws(s):// URL makes useChat use a WebSocket. */
function apiUrl(transport: 'http' | 'ws', scenario: string): string {
  const path = `/api/chat?scenario=${scenario}`;
  if (transport === 'http') return path;
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${window.location.host}${path}`;
}

/** The pretend browser-side tool. */
function getWeather(call: ToolCall) {
  const { city } = JSON.parse(call.function.arguments || '{}') as { city?: string };
  return { city, tempC: 18 };
}

export function App() {
  const [tab, setTab] = useState<'chat' | 'voice'>(() =>
    window.location.hash === '#voice' ? 'voice' : 'chat',
  );
  const show = (next: 'chat' | 'voice') => {
    setTab(next);
    window.history.replaceState(null, '', `#${next}`);
  };

  return (
    <div className="app">
      <header className="header">
        <h1>CogniKit Playground</h1>
        <nav className="tabs" aria-label="Demos">
          <button type="button" aria-pressed={tab === 'chat'} onClick={() => show('chat')}>
            Chat
          </button>
          <button type="button" aria-pressed={tab === 'voice'} onClick={() => show('voice')}>
            Voice
          </button>
        </nav>
        {tab === 'chat' ? (
          <p>
            <code>useChat</code> from <code>@cognikit/core/react</code> against the reference
            backend. Timeout {TIMEOUT_MS / 1000} s.
          </p>
        ) : (
          <p>
            <code>useVoice</code> from <code>@cognikit/core/react</code> against the reference
            backend's scripted voice agent (WebSocket).
          </p>
        )}
      </header>
      {tab === 'chat' ? <ChatDemo /> : <VoiceDemo />}
    </div>
  );
}

function ChatDemo() {
  const [scenario, setScenario] = useState<string>('echo');
  const [transport, setTransport] = useState<'http' | 'ws'>('http');
  const [autoTools, setAutoTools] = useState(true);
  const [input, setInput] = useState('');
  const [log, setLog] = useState<string[]>([]);

  // Middleware sees every chunk before useChat does — used here for the inspector.
  const logChunks: StreamMiddleware = {
    name: 'inspector',
    transformChunk(chunk) {
      setLog((lines) => [...lines, JSON.stringify(chunk)]);
    },
  };

  const chat = useChat({
    api: apiUrl(transport, scenario),
    timeout: TIMEOUT_MS,
    middleware: [logChunks],
    onToolCall: ({ toolCall }) => (autoTools ? getWeather(toolCall) : undefined),
  });
  const { messages, status, error, usage, pendingToolCalls } = chat;
  const busy = status === 'connecting' || status === 'streaming';

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    setLog([]);
    chat.send(text);
  }

  return (
    <div className="layout">
      <section className="chat" aria-label="Conversation">
        <div className="controls">
          <label>
            Scenario{' '}
            <select value={scenario} onChange={(e) => setScenario(e.target.value)} disabled={busy}>
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} - {s.hint}
                </option>
              ))}
            </select>
          </label>
          <label>
            Transport{' '}
            <select
              value={transport}
              onChange={(e) => setTransport(e.target.value as 'http' | 'ws')}
              disabled={busy}
            >
              <option value="http">HTTP + SSE</option>
              <option value="ws">WebSocket</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={autoTools}
              onChange={(e) => setAutoTools(e.target.checked)}
            />{' '}
            Run tools automatically
          </label>
        </div>

        <ol className="messages" aria-live="polite">
          {messages.map((m) => (
            <MessageView key={m.id} message={m} />
          ))}
        </ol>

        {error && <p className="error">Error: {error}</p>}
        {status === 'aborted' && <p className="note">Stopped.</p>}
        {pendingToolCalls.map((call) => (
          <button
            key={call.id}
            type="button"
            onClick={() => chat.addToolResult(call.id, getWeather(call))}
          >
            Approve {call.function.name} and continue
          </button>
        ))}

        <form className="composer" onSubmit={onSubmit}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="What's the weather in Paris?"
            aria-label="Message"
          />
          {busy ? (
            <button type="button" onClick={chat.stop}>
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!input.trim()}>
              Send
            </button>
          )}
          <button
            type="button"
            disabled={busy || messages.length === 0}
            onClick={() => {
              setLog([]);
              chat.retry();
            }}
          >
            {status === 'done' ? 'Regenerate' : 'Retry'}
          </button>
          <button
            type="button"
            onClick={() => {
              chat.reset();
              setLog([]);
            }}
          >
            Reset
          </button>
        </form>
      </section>

      <aside className="inspector" aria-label="Inspector">
        <h2>
          Status: <span className={`status status-${status}`}>{status}</span>
        </h2>
        {usage && (
          <p>
            Tokens: {usage.promptTokens} in, {usage.completionTokens} out
          </p>
        )}
        <h2>Chunks received</h2>
        <ol className="log">
          {log.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: an append-only log
            <li key={i}>{line}</li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

function MessageView({ message }: { message: Message }) {
  const text = typeof message.content === 'string' ? message.content : '';
  return (
    <li className={`message message-${message.role}`}>
      <span className="role">{message.role}</span>
      {message.reasoning?.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks never reorder
        <p key={i} className="reasoning">
          {r.text}
          {r.signature && <span className="signed"> (signed)</span>}
        </p>
      ))}
      {text && <p>{text}</p>}
      {message.toolCalls?.map((call) => (
        <p key={call.id} className="tool">
          → {call.function.name}({call.function.arguments})
        </p>
      ))}
      {message.toolResults?.map((r) => (
        <p key={r.toolCallId} className="tool">
          ← {r.toolName}: {JSON.stringify(r.result)}
        </p>
      ))}
    </li>
  );
}
