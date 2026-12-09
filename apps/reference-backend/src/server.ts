/**
 * A minimal backend speaking the CogniKit protocol (docs/protocol.md), with
 * no dependencies beyond Node's `http` module. It doesn't call a model: each
 * scenario scripts a reply so every client behavior can be exercised.
 *
 * Two transports, same scenarios:
 * - HTTP: `POST /api/chat`, answered with SSE (or JSON for `stream: false`).
 * - WebSocket: connect to `/api/chat`, send `{"type":"request","requestId",…}`
 *   frames, get chunk frames tagged with `requestId`.
 *
 * Pick a scenario with `?scenario=<name>` on the URL (for WebSocket, on the
 * URL you connect to), or an `x-scenario` header on HTTP. See SCENARIOS below.
 *
 * Voice: a scripted voice agent at `/api/voice` (WebSocket), speaking the
 * voice protocol (docs/voice-protocol.md). See voice.ts.
 */

import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { type VoiceStats, pickVoiceScenario, serveVoice } from './voice.js';
import { type WebSocketConnection, acceptWebSocket } from './websocket.js';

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
  /** Voice: pause between 100 ms frames of agent audio, in ms. Default 100 (real time). */
  voicePaceMs?: number;
}

/** Counters tests use to check what the server saw. */
export interface ServerStats {
  requests: number;
  /** Streams the client closed (or cancelled) before the server finished. */
  disconnects: number;
  /** WebSocket connections opened. */
  connections: number;
  /** The last request body received. */
  lastBody: unknown;
  /** Voice calls. */
  voice: VoiceStats;
}

export interface RunningServer {
  /** `http://…/api/chat` */
  url: string;
  /** `ws://…/api/chat` */
  wsUrl: string;
  /** `ws://…/api/voice` */
  voiceUrl: string;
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

/** Where a scenario writes its reply: an SSE response or one request on a WebSocket. */
interface Stream {
  readonly closed: boolean;
  send(chunk: Chunk): void;
  /** A keep-alive; WebSocket replies skip it. */
  comment(text: string): void;
  end(): void;
}

/** Opens an SSE response and returns helpers to write protocol chunks. */
function openStream(res: ServerResponse, onDisconnect: () => void): Stream {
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

/** Runs WebSocket requests: one `Stream` per `requestId`, ended by a `done` frame. */
function serveWebSocket(
  ws: WebSocketConnection,
  scenario: Scenario,
  stats: ServerStats,
  delayMs: number,
  isFlakyFailure: () => boolean,
): void {
  const running = new Map<string, { cancelled: boolean }>();
  const reply = (frame: Record<string, unknown>) => ws.send(JSON.stringify(frame));

  ws.onClose = () => {
    for (const request of running.values()) {
      if (!request.cancelled) stats.disconnects++;
    }
    running.clear();
  };

  ws.onMessage = (text) => {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(text);
    } catch {
      reply({ type: 'error', error: 'Bad request: invalid JSON', code: 'BAD_REQUEST' });
      return;
    }
    const requestId = typeof frame.requestId === 'string' ? frame.requestId : undefined;
    if (!requestId) return;

    if (frame.type === 'cancel') {
      const request = running.get(requestId);
      if (request && !request.cancelled) {
        request.cancelled = true;
        stats.disconnects++;
      }
      return;
    }
    if (frame.type !== 'request') return;

    const { type: _type, requestId: _id, ...body } = frame;
    if (!Array.isArray(body.messages)) {
      reply({ requestId, type: 'error', error: 'Bad request: "messages" must be an array' });
      return;
    }
    stats.requests++;
    stats.lastBody = body;

    // Every other `flaky` request drops the connection ("try again later"), so the client's retry succeeds.
    if (scenario === 'flaky' && isFlakyFailure()) {
      ws.close(1013, 'Busy, try again');
      return;
    }

    const request = { cancelled: false };
    running.set(requestId, request);
    const isClosed = () => request.cancelled || !ws.open;
    const stream: Stream = {
      get closed() {
        return isClosed();
      },
      send(chunk) {
        if (!isClosed()) reply({ ...chunk, requestId });
      },
      comment() {},
      end() {
        if (!isClosed()) reply({ type: 'done', requestId });
        running.delete(requestId);
      },
    };
    runScenario(scenario, body as unknown as ChatRequest, stream, delayMs)
      .catch((err) =>
        stream.send({ type: 'error', error: `Internal error: ${(err as Error).message}` }),
      )
      .finally(() => stream.end());
  };
}

function pickScenario(requested: unknown): Scenario {
  return (SCENARIOS as readonly string[]).includes(String(requested))
    ? (requested as Scenario)
    : 'echo';
}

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
  const stats: ServerStats = {
    requests: 0,
    disconnects: 0,
    connections: 0,
    lastBody: undefined,
    voice: { connections: 0, audioBytes: 0, lastStart: undefined, received: [] },
  };
  let flakyCount = 0;
  const isFlakyFailure = () => flakyCount++ % 2 === 0;
  let flakyVoiceCount = 0;
  const isFlakyVoiceFailure = () => flakyVoiceCount++ % 2 === 0;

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

    const scenario = pickScenario(
      url.searchParams.get('scenario') ?? req.headers['x-scenario'] ?? 'echo',
    );

    // Every other `flaky` request fails with 503, so the client's retry succeeds.
    if (scenario === 'flaky' && isFlakyFailure()) {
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

  // Upgraded sockets aren't closed by `closeAllConnections`, so track them.
  const upgraded = new Set<Duplex>();
  server.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/api/chat' && url.pathname !== '/api/voice') {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    const ws = acceptWebSocket(req, socket);
    if (!ws) return;
    upgraded.add(socket);
    socket.on('close', () => upgraded.delete(socket));
    if (url.pathname === '/api/voice') {
      serveVoice(ws, pickVoiceScenario(url.searchParams.get('scenario')), stats.voice, {
        paceMs: options.voicePaceMs ?? 100,
        isFlakyFailure: isFlakyVoiceFailure,
      });
      return;
    }
    stats.connections++;
    const scenario = pickScenario(url.searchParams.get('scenario') ?? 'echo');
    serveWebSocket(ws, scenario, stats, delayMs, isFlakyFailure);
  });

  return new Promise((resolve) => {
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}/api/chat`,
        wsUrl: `ws://127.0.0.1:${port}/api/chat`,
        voiceUrl: `ws://127.0.0.1:${port}/api/voice`,
        stats,
        close: () =>
          new Promise<void>((done) => {
            for (const socket of upgraded) socket.destroy();
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
