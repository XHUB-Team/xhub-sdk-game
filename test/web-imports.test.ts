import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const WEB_DIR = new URL('../src/web/', import.meta.url).pathname;
const IMPORT = /(?:import|export)[^'"]*from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

it('browser entry imports neither the server entry nor Node built-ins', () => {
  const files = readdirSync(WEB_DIR, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  const bad: string[] = [];
  for (const file of files) {
    const code = readFileSync(join(WEB_DIR, file), 'utf8');
    for (const match of code.matchAll(IMPORT)) {
      const spec = match[1] ?? match[2] ?? '';
      if (spec.includes('server') || spec.startsWith('node:')) bad.push(`${file}: ${spec}`);
    }
  }
  expect(bad).toEqual([]);
});
