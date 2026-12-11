import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const GAME_LITERALS = [/\bsi_/, /spider/i, /neon/i, /nexalix/i, /crystal/i, /кристалл/i, /online\.xhub\.spiderinvasion/i];

const ROOT = new URL('../', import.meta.url).pathname;

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|cs|jslib|html|md)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(ROOT.length));
}

describe('built files carry no game literals', () => {
  for (const file of ['dist/server/index.js', 'dist/web/index.js']) {
    it(file, () => {
      const code = read(file);
      for (const literal of GAME_LITERALS) expect(code).not.toMatch(literal);
    });
  }

  it('browser entry has no merchant secret header', () => {
    expect(read('dist/web/index.js')).not.toMatch(/x-api-secret/i);
  });
});

describe('sources carry no game literals', () => {
  for (const dir of ['src', 'examples']) {
    for (const file of files(dir)) {
      it(file, () => {
        const text = read(file);
        for (const literal of GAME_LITERALS) expect(text).not.toMatch(literal);
      });
    }
  }
  it('README and skill', () => {
    for (const file of ['README.md', 'README.ru.md', 'skills/xhub-game-sdk/SKILL.md']) {
      for (const literal of GAME_LITERALS) expect(read(file)).not.toMatch(literal);
    }
  });
});
