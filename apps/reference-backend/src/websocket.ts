/**
 * Just enough of RFC 6455 to serve WebSocket clients without a dependency:
 * the upgrade handshake, text and binary frames (fragmented or not),
 * ping/pong and close. Not meant for production — use a real
 * WebSocket library in your backend.
 */

import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const HANDSHAKE_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TEXT = 0x1;
const BINARY = 0x2;
const CLOSE = 0x8;
const PING = 0x9;
const PONG = 0xa;

export interface WebSocketConnection {
  readonly open: boolean;
  send(text: string): void;
  sendBinary(data: Buffer): void;
  close(code?: number, reason?: string): void;
  onMessage: (text: string) => void;
  onBinary: (data: Buffer) => void;
  onClose: () => void;
}

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length;
  const header =
    length < 126
      ? Buffer.from([0x80 | opcode, length])
      : length < 65536
        ? Buffer.from([0x80 | opcode, 126, length >> 8, length & 0xff])
        : Buffer.concat([Buffer.from([0x80 | opcode, 127]), bigEndian64(length)]);
  return Buffer.concat([header, payload]);
}

function bigEndian64(n: number): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
}

/**
 * Complete the handshake for an `upgrade` request. Returns `undefined` (and
 * rejects the request) if it isn't a valid WebSocket upgrade.
 */
export function acceptWebSocket(
  req: IncomingMessage,
  socket: Duplex,
): WebSocketConnection | undefined {
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string' || req.headers.upgrade?.toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return undefined;
  }
  const accept = createHash('sha1')
    .update(key + HANDSHAKE_GUID)
    .digest('base64');
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n'),
  );

  let open = true;
  let buffered = Buffer.alloc(0);
  let fragments: Buffer[] = [];

  const connection: WebSocketConnection = {
    get open() {
      return open;
    },
    send(text) {
      if (open) socket.write(encodeFrame(TEXT, Buffer.from(text, 'utf8')));
    },
    sendBinary(data) {
      if (open) socket.write(encodeFrame(BINARY, data));
    },
    close(code = 1000, reason = '') {
      if (!open) return;
      const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
      payload.writeUInt16BE(code, 0);
      payload.write(reason, 2);
      socket.write(encodeFrame(CLOSE, payload));
      finish();
      socket.end();
    },
    onMessage: () => {},
    onBinary: () => {},
    onClose: () => {},
  };

  function finish(): void {
    if (!open) return;
    open = false;
    connection.onClose();
  }

  function handleFrame(fin: boolean, opcode: number, payload: Buffer): void {
    switch (opcode) {
      case PING:
        socket.write(encodeFrame(PONG, payload));
        return;
      case PONG:
        return;
      case CLOSE:
        connection.close(payload.length >= 2 ? payload.readUInt16BE(0) : 1000);
        return;
      default:
        // Text (1), binary (2) or a continuation (0) of either.
        fragments.push(payload);
        if (!fin) return;
        if (opcode === TEXT || opcode === 0) {
          connection.onMessage(Buffer.concat(fragments).toString('utf8'));
        } else if (opcode === BINARY) {
          connection.onBinary(Buffer.concat(fragments));
        }
        fragments = [];
    }
  }

  // Data may arrive split or several frames at once: parse whatever is complete.
  let messageOpcode = TEXT;
  socket.on('data', (data: Buffer) => {
    buffered = Buffer.concat([buffered, data]);
    while (buffered.length >= 2) {
      const fin = (buffered[0] & 0x80) !== 0;
      const opcode = buffered[0] & 0x0f;
      const masked = (buffered[1] & 0x80) !== 0;
      let length = buffered[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffered.length < 4) return;
        length = buffered.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffered.length < 10) return;
        length = Number(buffered.readBigUInt64BE(2));
        offset = 10;
      }
      const maskOffset = offset;
      if (masked) offset += 4;
      if (buffered.length < offset + length) return;

      const payload = Buffer.from(buffered.subarray(offset, offset + length));
      if (masked) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= buffered[maskOffset + (i % 4)];
      }
      buffered = buffered.subarray(offset + length);

      // A continuation frame carries the opcode of the frame that started the message.
      if (opcode !== 0 && opcode < 0x8) messageOpcode = opcode;
      handleFrame(fin, opcode === 0 ? messageOpcode : opcode, payload);
    }
  });
  socket.on('close', finish);
  socket.on('error', finish);

  return connection;
}
