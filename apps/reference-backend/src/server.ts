/**
 * A minimal backend speaking the CogniKit protocol (docs/protocol.md), with
 * no dependencies beyond Node's `http` module. It doesn't call a model: each
 * scenario scripts a reply so every client behavior can be exercised.
 *
 * Pick a scenario with `?scenario=<name>` or an `x-scenario` header on
 * `POST /api/chat`. See SCENARIOS below.
 */

import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const SCENARIOS = [
  'echo',
  'tools',
  'reasoning',
  'slow',
  'keepalive',
  'stall',
  'flaky',
  'error',
  'invalid',
] as const;
export type Scenario = (typeof SCENARIOS)[number];

export interface ServerOptions {
  /** Port to listen on; `0` picks a free one. Default `0`. */
  port?: number;
  /** Pause between streamed chunks, in ms. Default 30. */
  delayMs?: number;
}

/** Counters tests use to check what the server saw. */
export interface ServerStats {
  requests: number;
  /** Streams the client closed before the server finished. */
  disconnects: number;
  /** The last request body received. */
  lastBody: unknown;
}

export interface RunningServer {
  url: string;
  stats: ServerStats;
  close: () => Promise<void>;
}

type Chunk = Record<string, unknown> & { type: string };

interface ChatRequest {
  messages: Array<{ role: string; content: unknown; toolResults?: Array<{ result: unknown }> }>;
  stream?: boolean;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The text of a message's content, which may be a string or content parts. */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((p): p is { type: 'text'; text: string } => p?.type === 'text')
    .map((p) => p.text)
    .join('');
}

function lastUserText(body: ChatRequest): string {
  const user = [...body.messages].reverse().find((m) => m.role === 'user');
  return user ? textOf(user.content) : '';
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

/** Allow a browser app on another origin, including with cookies. */
function setCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (!origin) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Scenario');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Vary', 'Origin');
}

/** Opens an SSE response and returns helpers to write protocol chunks. */
function openStream(res: ServerResponse, onDisconnect: () => void) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Accel-Buffering': 'no',
  });
  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
      onDisconnect();
    }
  });
  return {
    get closed() {
      return closed;
    },
    send(chunk: Chunk) {
      if (!closed) res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    },
    comment(text: string) {
      if (!closed) res.write(`: ${text}\n\n`);
    },
    end() {
      if (!closed) res.end();
    },
  };
}

type Stream = ReturnType<typeof openStream>;

/** Send text word by word, stopping early if the client disconnects. */
async function streamText(stream: Stream, text: string, delayMs: number): Promise<void> {
  for (const word of text.split(/(?<= )/)) {
    if (stream.closed) return;
    stream.send({ type: 'text-delta', textDelta: word });
    await wait(delayMs);
  }
}

async function runScenario(
  scenario: Scenario,
  body: ChatRequest,
  stream: Stream,
  delayMs: number,
): Promise<void> {
  const said = lastUserText(body);

  switch (scenario) {
    case 'echo':
      await streamText(stream, `You said: ${said || '(nothing)'} — héllo 👋`, delayMs);
      stream.send({
        type: 'finish',
        finishReason: 'stop',
        usage: { promptTokens: 5, completionTokens: 9 },
      });
      return;

    case 'tools': {
      const last = body.messages.at(-1);
      if (last?.role === 'tool' && last.toolResults?.length) {
        // Second turn: the client ran the tool and sent the result back.
        const result = JSON.stringify(last.toolResults[0].result);
        await streamText(stream, `The tool returned ${result}.`, delayMs);
        stream.send({ type: 'finish', finishReason: 'stop' });
        return;
      }
      const city = /in ([A-Z][\p{L}]+)/u.exec(said)?.[1] ?? 'Paris';
      stream.send({
        type: 'tool-call',
        toolCall: {
          id: 'call_1',
          type: 'function',
          function: { name: 'get_weather', arguments: '' },
        },
      });
      for (const piece of ['{"city":', JSON.stringify(city), '}']) {
        await wait(delayMs);
        stream.send({ type: 'tool-call-delta', toolCallId: 'call_1', delta: piece });
      }
      stream.send({ type: 'finish', finishReason: 'tool-calls' });
      return;
    }

    case 'reasoning':
      for (const piece of ['The user wants ', 'a short answer.']) {
        stream.send({ type: 'reasoning-delta', textDelta: piece });
        await wait(delayMs);
      }
      stream.send({ type: 'reasoning-delta', textDelta: '', signature: 'sig-abc' });
      await streamText(stream, 'Here is a short answer.', delayMs);
      stream.send({ type: 'finish', finishReason: 'stop' });
      return;

    case 'slow':
      // About 10 seconds of output, to try "stop" against.
      for (let i = 1; i <= 200 && !stream.closed; i++) {
        stream.send({ type: 'text-delta', textDelta: `${i} ` });
        await wait(50);
      }
      stream.send({ type: 'finish', finishReason: 'stop' });
      return;

    case 'keepalive':
      // A long pause covered by keep-alive comments, so client timeouts don't fire.
      for (let i = 0; i < 10 && !stream.closed; i++) {
        stream.comment('keep-alive');
        await wait(delayMs);
      }
      await streamText(stream, 'Done thinking.', delayMs);
      stream.send({ type: 'finish', finishReason: 'stop' });
      return;

    case 'stall':
      // One chunk, then silence until the client gives up.
      stream.send({ type: 'text-delta', textDelta: 'Starting… ' });
      await new Promise<void>((resolve) => {
        const check = setInterval(() => {
          if (stream.closed) {
            clearInterval(check);
            resolve();
          }
        }, 20);
      });
      return;

    case 'error':
      await streamText(stream, 'Partial answer ', delayMs);
      stream.send({ type: 'error', error: 'The model backend failed', code: 'BACKEND_ERROR' });
      return;

    case 'invalid':
      // Off-spec on purpose: "delta" instead of "textDelta".
      stream.send({ type: 'text-delta', delta: 'oops' });
      stream.send({ type: 'finish', finishReason: 'stop' });
      return;

    case 'flaky':
      // Reached only on requests that weren't failed in handle(); see there.
      await streamText(stream, `Recovered after a retry. You said: ${said}`, delayMs);
      stream.send({ type: 'finish', finishReason: 'stop' });
      return;
  }
}

/** Start the server. Resolves once it is listening. */
export function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const delayMs = options.delayMs ?? 30;
  const stats: ServerStats = { requests: 0, disconnects: 0, lastBody: undefined };
  let flakyCount = 0;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    setCors(req, res);
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    if (req.method !== 'POST' || url.pathname !== '/api/chat') {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found: POST /api/chat');
      return;
    }

    let body: ChatRequest;
    try {
      body = (await readJson(req)) as ChatRequest;
      if (!Array.isArray(body?.messages)) throw new Error('"messages" must be an array');
    } catch (err) {
      res
        .writeHead(400, { 'Content-Type': 'text/plain' })
        .end(`Bad request: ${(err as Error).message}`);
      return;
    }
    stats.requests++;
    stats.lastBody = body;

    const requested = url.searchParams.get('scenario') ?? req.headers['x-scenario'] ?? 'echo';
    const scenario = (SCENARIOS as readonly string[]).includes(String(requested))
      ? (requested as Scenario)
      : 'echo';

    // Every other `flaky` request fails with 503, so the client's retry succeeds.
    if (scenario === 'flaky' && flakyCount++ % 2 === 0) {
      res
        .writeHead(503, { 'Content-Type': 'text/plain', 'Retry-After': '0' })
        .end('Busy, try again');
      return;
    }

    if (body.stream === false) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          message: { content: `You said: ${lastUserText(body)}` },
          finishReason: 'stop',
          usage: { promptTokens: 5, completionTokens: 4 },
        }),
      );
      return;
    }

    const stream = openStream(res, () => stats.disconnects++);
    await runScenario(scenario, body, stream, delayMs);
    stream.end();
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(`Internal error: ${(err as Error).message}`);
    });
  });

  return new Promise((resolve) => {
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}/api/chat`,
        stats,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
