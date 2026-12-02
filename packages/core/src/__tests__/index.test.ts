import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VERSION } from '../index.js';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

describe('@cognikit/core', () => {
  it('exports the package version', () => {
    expect(VERSION).toBe(pkg.version);
  });
});
