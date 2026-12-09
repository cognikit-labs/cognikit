import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.join(import.meta.dirname, '../..');

/** Every source file reachable through relative imports from `entry`. */
function reachable(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const code = readFileSync(entry, 'utf8');
  for (const [, spec] of code.matchAll(/from\s+'(\.{1,2}\/[^']+)'/g)) {
    reachable(path.resolve(path.dirname(entry), spec.replace(/\.js$/, '.ts')), seen);
  }
  return seen;
}

describe('main and voice entries stay framework-free', () => {
  it.each(['index.ts', 'voice/index.ts'])(
    'nothing reachable from src/%s imports React or src/react',
    (entry) => {
      const files = [...reachable(path.join(SRC, entry))];
      expect(files.length).toBeGreaterThan(5);
      for (const file of files) {
        expect(path.relative(SRC, file)).not.toMatch(/^react\//);
        expect(readFileSync(file, 'utf8')).not.toMatch(/from\s+'react(-dom)?(\/[^']*)?'/);
      }
    },
  );
});
