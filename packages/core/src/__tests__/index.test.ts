import { describe, expect, it } from 'vitest';
import { VERSION } from '../index.js';

describe('@cognikit/core', () => {
  it('exports a version string', () => {
    expect(VERSION).toBe('0.1.3');
  });
});
