import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';

const LIMIT_BYTES = 30 * 1024;

it('browser entry with styles and texts is at most 30 KB gzip', () => {
  const dir = new URL('../dist/web/', import.meta.url);
  const files = readdirSync(dir).filter((name) => /\.(js|css)$/.test(name));
  const total = files.reduce((sum, name) => sum + gzipSync(readFileSync(new URL(name, dir))).length, 0);
  expect(files.length).toBeGreaterThan(0);
  expect(total).toBeLessThanOrEqual(LIMIT_BYTES);
});
