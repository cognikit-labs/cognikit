export default function GettingStarted() {
  return (
    <article className="doc-page">
      <h1>Getting Started</h1>
      <p className="doc-subtitle">
        Stream AI replies from your own backend into your frontend in a few minutes.
      </p>

      <h2>How it fits together</h2>
      <p>
        Your frontend sends the conversation to <strong>your backend</strong>. Your backend calls
        whatever model or agent you use — API keys stay on the server — and streams the reply back
        in the small CogniKit protocol. <code>@cognikit/core</code> handles the frontend side.
      </p>

      <h2>Prerequisites</h2>
      <ul>
        <li>
          <strong>Node.js</strong> 20 or later for your frontend tooling
        </li>
        <li>A backend you control, in any language, that can stream an HTTP response</li>
      </ul>

      <h2>1. Install</h2>
      <pre>
        <code>npm install @cognikit/core</code>
      </pre>

      <h2>2. Stream a reply in the frontend</h2>
      <pre>
        <code>{`import { runChat } from "@cognikit/core";

const { done, abort } = runChat({
  api: "/api/chat",
  messages: [{ id: "1", role: "user", content: "Tell me a joke" }],
  onChunk(chunk) {
    if (chunk.type === "text-delta") output.textContent += chunk.textDelta;
  },
});

const reply = await done;      // the assembled message
console.log(reply.finishReason); // "stop", "tool-calls", ...`}</code>
      </pre>

      <h2>3. Answer from your backend</h2>
      <p>
        Respond with <code>Content-Type: text/event-stream</code> and one JSON chunk per event,
        ending with a <code>finish</code> chunk. A Web-standard handler (Next.js, Hono, Bun, Deno,
        Cloudflare Workers):
      </p>
      <pre>
        <code>{`export async function POST(req: Request) {
  const { messages } = await req.json();
  const encoder = new TextEncoder();

  const body = new ReadableStream({
    async start(controller) {
      const send = (chunk: object) =>
        controller.enqueue(encoder.encode(\`data: \${JSON.stringify(chunk)}\\n\\n\`));
      for await (const text of generateReply(messages)) {
        send({ type: "text-delta", textDelta: text }); // your model's output
      }
      send({ type: "finish", finishReason: "stop" });
      controller.close();
    },
  });

  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}`}</code>
      </pre>
      <p>
        The protocol spec (<code>docs/protocol.md</code> in the repository) covers tool calls,
        errors and retries, and has Express and FastAPI versions of this handler.
      </p>

      <h2>Next steps</h2>
      <ul>
        <li>
          Use <code>streamChat()</code> to iterate over chunks yourself, or <code>chatMachine</code>{' '}
          to keep multi-turn conversation state.
        </li>
        <li>
          A React <code>useChat</code> hook is the next package on the roadmap.
        </li>
      </ul>
    </article>
  );
}
