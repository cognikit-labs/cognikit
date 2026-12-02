import { SCENARIOS, startServer } from './server.js';

const port = Number(process.env.PORT ?? 8787);
const server = await startServer({ port });

console.info(`CogniKit reference backend on ${server.url}`);
console.info(`Scenarios (?scenario=…): ${SCENARIOS.join(', ')}`);
