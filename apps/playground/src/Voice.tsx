import { type VoiceTurn, useVoice } from '@cognikit/core/react';
import { type FormEvent, useRef, useState } from 'react';

/** Voice agent scenarios of the reference backend (apps/reference-backend/src/voice.ts). */
const SCENARIOS = [
  { id: 'agent', hint: 'Scripted agent' },
  { id: 'flaky', hint: 'First connection drops before ready; the retry works' },
  { id: 'refuse', hint: 'Every connection is refused (4001)' },
  { id: 'silent', hint: 'Never gets ready; times out' },
] as const;

/** A tiny "survey" the agent walks through: the page owns which question is on screen. */
const QUESTIONS = [
  'How satisfied are you with your commute, from 1 to 5?',
  'Which city do you live in?',
  'What would make your commute better?',
];

const READY_TIMEOUT_MS = 4000;

function voiceUrl(scenario: string): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${window.location.host}/api/voice?scenario=${scenario}`;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function VoiceDemo() {
  const [scenario, setScenario] = useState<string>('agent');
  const [micMode, setMicMode] = useState<'push-to-talk' | 'open'>('push-to-talk');
  const [useMic, setUseMic] = useState(true);
  const [question, setQuestion] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [input, setInput] = useState('');
  const [log, setLog] = useState<string[]>([]);
  // The question on screen, read by callbacks that outlive a render.
  const questionRef = useRef(0);
  questionRef.current = question;

  const screenText = (index: number) =>
    index < QUESTIONS.length
      ? `Question ${index + 1}: ${QUESTIONS[index]}`
      : 'That was the last question. Say or type "bye" to end the call.';

  /** Save an answer and show the next question, as the page would after a tap. */
  function saveAnswer(answer: string): number {
    const index = questionRef.current;
    setAnswers((all) => {
      const next = [...all];
      next[index] = answer;
      return next;
    });
    const next = Math.min(index + 1, QUESTIONS.length);
    questionRef.current = next;
    setQuestion(next);
    return next;
  }

  const voice = useVoice({
    url: voiceUrl(scenario),
    micMode,
    microphone: useMic,
    readyTimeout: READY_TIMEOUT_MS,
    reconnect: { attempts: 3, delays: [500, 1000, 2000] },
    metadata: { demo: 'playground' },
    onEvent: (event) => setLog((lines) => [...lines.slice(-200), JSON.stringify(event)]),
    // After every (re)connect: tell the agent what is on screen.
    onReady: ({ sendMessage }) =>
      sendMessage({ type: 'set_block', say: screenText(questionRef.current) }),
    // The agent asks the page to save an answer.
    onToolCall: async ({ toolCall }) => {
      if (toolCall.function.name !== 'submit_answer') throw new Error('unknown tool');
      const { answer } = JSON.parse(toolCall.function.arguments) as { answer?: string };
      if (!answer) throw new Error('an answer is required');
      if (questionRef.current >= QUESTIONS.length) throw new Error('there are no more questions');
      setDraft(answer);
      await wait(500); // let the answer show on screen before moving on
      const next = saveAnswer(answer);
      setDraft('');
      return { saved: true, say: screenText(next) };
    },
  });
  const { status, agentState, transcript, micEnabled, error, end } = voice;
  const inCall = status === 'connecting' || status === 'connected' || status === 'reconnecting';

  function onSubmitText(event: FormEvent) {
    event.preventDefault();
    if (voice.sendText(input.trim())) setInput('');
  }

  /** The tester answers on screen instead of speaking. */
  function onSubmitAnswer(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || question >= QUESTIONS.length) return;
    const next = saveAnswer(draft.trim());
    setDraft('');
    voice.sendMessage({ type: 'set_block', say: screenText(next) });
  }

  return (
    <div className="layout">
      <section className="chat" aria-label="Voice call">
        <div className="controls">
          <label>
            Scenario{' '}
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              disabled={inCall}
            >
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} - {s.hint}
                </option>
              ))}
            </select>
          </label>
          <label>
            Mic{' '}
            <select
              value={useMic ? micMode : 'off'}
              onChange={(e) => {
                const value = e.target.value;
                setUseMic(value !== 'off');
                if (value !== 'off') setMicMode(value as 'push-to-talk' | 'open');
              }}
              disabled={inCall}
            >
              <option value="push-to-talk">Tap to talk</option>
              <option value="open">Hands-free</option>
              <option value="off">Off (type only)</option>
            </select>
          </label>
          {inCall ? (
            <button type="button" onClick={voice.disconnect}>
              End call
            </button>
          ) : (
            <button type="button" onClick={voice.connect}>
              {status === 'idle' ? 'Start call' : 'Continue by voice'}
            </button>
          )}
        </div>

        <div className="screen" aria-live="polite">
          <p className="role">On screen</p>
          <p className="question">{screenText(question)}</p>
          {question < QUESTIONS.length && (
            <form className="composer" onSubmit={onSubmitAnswer}>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Answer on screen, or by voice"
                aria-label="Answer"
              />
              <button type="submit" disabled={!draft.trim()}>
                Next
              </button>
            </form>
          )}
          {answers.length > 0 && (
            <p className="note">Saved: {answers.map((a, i) => `Q${i + 1} ${a}`).join(' · ')}</p>
          )}
        </div>

        <ol className="messages" aria-label="Transcript">
          {transcript.map((turn) => (
            <TurnView key={turn.id} turn={turn} />
          ))}
        </ol>

        {error && <p className="error">Error: {error}</p>}
        {end && (
          <p className="note">
            Call ended by {end.by}
            {end.reason ? ` (${end.reason})` : ''}.
          </p>
        )}

        <form className="composer" onSubmit={onSubmitText}>
          {useMic && micMode === 'push-to-talk' && (
            <button
              type="button"
              className={micEnabled ? 'talk talk-on' : 'talk'}
              disabled={status !== 'connected'}
              aria-pressed={micEnabled}
              onClick={() => voice.setMicEnabled(!micEnabled)}
            >
              {micEnabled ? 'Listening… tap to stop' : 'Tap to talk'}
            </button>
          )}
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Type to the agent: "answer 4", "long", "drop", "bye"'
            aria-label="Message to the agent"
          />
          <button type="submit" disabled={status !== 'connected' || !input.trim()}>
            Send
          </button>
        </form>
      </section>

      <aside className="inspector" aria-label="Inspector">
        <h2>
          Status: <span className={`status status-${status}`}>{status}</span>
          {agentState && <span className="note"> · agent {agentState}</span>}
        </h2>
        <p className="note">
          Mic {useMic ? (micEnabled ? 'on' : 'muted') : 'off'}. The reference agent has no speech
          recognition: it notices when you speak, and understands typed text.
        </p>
        <h2>Events received</h2>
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

function TurnView({ turn }: { turn: VoiceTurn }) {
  return (
    <li
      className={`message message-${turn.role === 'user' ? 'user' : 'assistant'}${turn.final ? '' : ' draft'}`}
    >
      <span className="role">{turn.role}</span>
      <p>{turn.text}</p>
    </li>
  );
}
