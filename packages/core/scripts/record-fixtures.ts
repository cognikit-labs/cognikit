/**
 * Records real provider SSE streams to `src/__tests__/fixtures/recorded/`
 * for use by the contract tests in `src/__tests__/contract/`.
 *
 * This script makes real, billed API calls directly against each
 * provider's native endpoint (not through a CogniKit backend). It is
 * NEVER run in CI — it requires live API keys and costs money. Run it
 * manually, periodically, whenever a provider announces API changes:
 *
 *   RECORD_FIXTURES=1 OPENAI_API_KEY=sk-... pnpm fixtures:record openai
 *   RECORD_FIXTURES=1 ANTHROPIC_API_KEY=sk-ant-... pnpm fixtures:record anthropic
 *   RECORD_FIXTURES=1 GEMINI_API_KEY=... pnpm fixtures:record gemini
 *
 * After recording, review the diff against the committed fixtures and the
 * contract test snapshot diff before committing — a changed fixture means
 * the provider's wire format changed, which is exactly what this exists
 * to catch.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const FIXTURES_DIR = path.join(import.meta.dirname, '../src/__tests__/fixtures/recorded');

interface Scenario {
  name: string;
  buildRequest: () => { url: string; headers: Record<string, string>; body: unknown };
}

const TOOLS = {
  openai: [
    {
      type: 'function',
      function: {
        name: 'get_weather',
        description: 'Get the current weather for a city',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_time',
        description: 'Get the current time in a timezone',
        parameters: {
          type: 'object',
          properties: { tz: { type: 'string' } },
          required: ['tz'],
        },
      },
    },
  ],
  anthropic: [
    {
      name: 'get_weather',
      description: 'Get the current weather for a city',
      input_schema: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      },
    },
    {
      name: 'get_time',
      description: 'Get the current time in a timezone',
      input_schema: { type: 'object', properties: { tz: { type: 'string' } }, required: ['tz'] },
    },
  ],
  gemini: {
    functionDeclarations: [
      {
        name: 'get_weather',
        description: 'Get the current weather for a city',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
      {
        name: 'get_time',
        description: 'Get the current time in a timezone',
        parameters: { type: 'object', properties: { tz: { type: 'string' } }, required: ['tz'] },
      },
    ],
  },
};

const SCENARIOS: Record<string, Scenario[]> = {
  openai: [
    {
      name: 'text-only',
      buildRequest: () => ({
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: {
          model: 'gpt-4o-2024-08-06',
          stream: true,
          messages: [{ role: 'user', content: 'Say hello in one short sentence.' }],
        },
      }),
    },
    {
      name: 'parallel-tool-calls',
      buildRequest: () => ({
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: {
          model: 'gpt-4o-2024-08-06',
          stream: true,
          tools: TOOLS.openai,
          tool_choice: 'required',
          messages: [
            {
              role: 'user',
              content: 'Get the weather in NYC and the time in UTC — call both tools at once.',
            },
          ],
        },
      }),
    },
    {
      name: 'multi-choice-n2',
      buildRequest: () => ({
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: {
          model: 'gpt-4o-2024-08-06',
          stream: true,
          n: 2,
          messages: [{ role: 'user', content: 'Give me one fun fact.' }],
        },
      }),
    },
  ],
  anthropic: [
    {
      name: 'parallel-tool-use',
      buildRequest: () => ({
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
          'anthropic-version': '2023-06-01',
        },
        body: {
          model: 'claude-sonnet-4-5-20250929',
          max_tokens: 1024,
          stream: true,
          tools: TOOLS.anthropic,
          tool_choice: { type: 'any' },
          messages: [
            {
              role: 'user',
              content: 'Get the weather in NYC and the time in UTC — call both tools at once.',
            },
          ],
        },
      }),
    },
    {
      name: 'extended-thinking',
      buildRequest: () => ({
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
          'anthropic-version': '2023-06-01',
        },
        body: {
          model: 'claude-sonnet-4-5-20250929',
          max_tokens: 4096,
          stream: true,
          thinking: { type: 'enabled', budget_tokens: 2048 },
          messages: [{ role: 'user', content: 'What is 17 * 23? Think it through.' }],
        },
      }),
    },
  ],
  gemini: [
    {
      name: 'parallel-function-calls',
      buildRequest: () => ({
        url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse&key=${process.env.GEMINI_API_KEY}`,
        headers: {},
        body: {
          contents: [
            {
              role: 'user',
              parts: [
                { text: 'Get the weather in NYC and the time in UTC — call both tools at once.' },
              ],
            },
          ],
          tools: [TOOLS.gemini],
        },
      }),
    },
    {
      name: 'multi-candidate',
      buildRequest: () => ({
        url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse&key=${process.env.GEMINI_API_KEY}`,
        headers: {},
        body: {
          contents: [{ role: 'user', parts: [{ text: 'Give me one fun fact.' }] }],
          generationConfig: { candidateCount: 2 },
        },
      }),
    },
  ],
};

const API_KEY_ENV: Record<string, string> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
};

async function record(provider: string, scenario: Scenario): Promise<void> {
  const { url, headers, body } = scenario.buildRequest();
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

  if (!response.body) {
    throw new Error(`No response body for ${provider}/${scenario.name}`);
  }

  const raw = await response.text();
  const dir = path.join(FIXTURES_DIR, provider);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${scenario.name}.raw.sse`), raw, 'utf8');
  await writeFile(
    path.join(dir, `${scenario.name}.meta.json`),
    // biome-ignore lint/style/useNamingConvention: JSON key convention differs from JS
    `${JSON.stringify(
      {
        provider,
        scenario: scenario.name,
        source: 'recorded live via scripts/record-fixtures.ts',
        recordedAt: new Date().toISOString(),
        status: response.status,
        // Only safe, non-identifying response headers — never Authorization,
        // org/account IDs, or anything credential-adjacent.
        responseHeaders: {
          'content-type': response.headers.get('content-type'),
        },
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(`Recorded ${provider}/${scenario.name} (${raw.length} bytes)`);
}

async function main(): Promise<void> {
  if (process.env.RECORD_FIXTURES !== '1') {
    console.error(
      'Refusing to run without RECORD_FIXTURES=1 — this script makes real, billed API calls.',
    );
    process.exit(1);
  }

  const requestedProvider = process.argv[2];
  const providers = requestedProvider ? [requestedProvider] : Object.keys(SCENARIOS);

  for (const provider of providers) {
    const scenarios = SCENARIOS[provider];
    if (!scenarios) {
      console.error(`Unknown provider "${provider}". Known: ${Object.keys(SCENARIOS).join(', ')}`);
      process.exit(1);
    }
    const keyEnv = API_KEY_ENV[provider];
    if (!process.env[keyEnv]) {
      console.error(`Missing ${keyEnv} — skipping ${provider}`);
      continue;
    }
    for (const scenario of scenarios) {
      await record(provider, scenario);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
