export default function GettingStarted() {
  return (
    <article className="doc-page">
      <h1>Getting Started</h1>
      <p className="doc-subtitle">
        Learn how to build your first AI-powered application with CogniKit in under 5 minutes.
      </p>

      <h2>Prerequisites</h2>
      <ul>
        <li>
          <strong>Node.js</strong> 20 or later
        </li>
        <li>
          <strong>pnpm</strong> 9 or later (recommended)
        </li>
        <li>
          A <strong>React 19</strong> project (Vite, Next.js, Remix, etc.)
        </li>
        <li>An API key from your preferred provider (OpenAI, Anthropic, Google, etc.)</li>
      </ul>

      <h2>Quick Start</h2>
      <p>
        After installing the packages, you can start streaming AI responses in just a few lines of
        code. Here&apos;s a minimal example using the React hooks:
      </p>

      <pre>
        <code>{`import { useChat } from "@cognikit/react";

function ChatBox() {
  const { messages, input, setInput, send } = useChat({
    provider: "openai",
    model: "gpt-4o",
  });

  return (
    <div>
      {messages.map((msg, i) => (
        <p key={i}>
          <strong>{msg.role}:</strong> {msg.content}
        </p>
      ))}
      <input
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Say something..."
      />
      <button onClick={send}>Send</button>
    </div>
  );
}`}</code>
      </pre>

      <h2>Setting up a Provider</h2>
      <p>
        CogniKit supports multiple providers out of the box. Configure your provider once and use it
        throughout your application:
      </p>

      <pre>
        <code>{`import { createProvider } from "@cognikit/core";

const openai = createProvider({
  type: "openai",
  apiKey: process.env.OPENAI_API_KEY,
  defaultModel: "gpt-4o",
});`}</code>
      </pre>

      <h2>Provider Configuration</h2>
      <p>
        Each provider supports its own set of models and configuration options. Pass your API key
        via environment variables for security:
      </p>

      <pre>
        <code>{`# .env
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
GOOGLE_API_KEY=...`}</code>
      </pre>

      <blockquote>
        <p>
          <strong>Security tip:</strong> Never expose your API keys in client-side code. Use
          environment variables and proxy requests through your backend when needed.
        </p>
      </blockquote>

      <h2>Streaming Responses</h2>
      <p>
        CogniKit is built from the ground up for streaming. Every response is delivered
        token-by-token for a real-time experience:
      </p>

      <pre>
        <code>{`import { stream } from "@cognikit/core";

async function generateResponse(prompt: string) {
  const response = await stream({
    provider: openai,
    messages: [{ role: "user", content: prompt }],
  });

  for await (const chunk of response) {
    console.log(chunk.content); // Logged as it arrives
  }
}`}</code>
      </pre>

      <h2>Next Steps</h2>
      <ul>
        <li>
          Browse the{' '}
          <button type="button" onClick={(e) => e.preventDefault()}>
            Packages
          </button>{' '}
          overview to see all available modules.
        </li>
        <li>
          Check out the <strong>Playground</strong> app for interactive examples.
        </li>
        <li>
          Read the in-depth guides for advanced streaming, tool calling, and provider configuration.
        </li>
      </ul>
    </article>
  );
}
