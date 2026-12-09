import { SCENARIOS, startServer } from './server.js';
import { VOICE_SCENARIOS } from './voice.js';

const port = Number(process.env.PORT ?? 8787);
const server = await startServer({ port });

console.info(
  `CogniKit reference backend on ${server.url} (HTTP/SSE) and ${server.wsUrl} (WebSocket)`,
);
console.info(`Scenarios (?scenario=…): ${SCENARIOS.join(', ')}`);
console.info(`Voice agent on ${server.voiceUrl} (?scenario=${VOICE_SCENARIOS.join('|')})`);
