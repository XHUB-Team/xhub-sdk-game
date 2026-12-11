import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as server from '../src/server/index.js';
import * as web from '../src/web/index.js';

const ROOT = new URL('../', import.meta.url).pathname;
const DOCS = ['README.md', 'README.ru.md', 'skills/xhub-game-sdk/SKILL.md'];
const OUT = join(ROOT, 'test/artifacts/docs-snippets');

const PRELUDE = `
export {};
declare const order: { id: string; amountRub: string; paymentId: string };
declare const player: { id: string; createdAt: string; phone: string; email: string };
declare const product: { title: string };
declare const session: { token: string };
declare const req: { headers: Record<string, string | string[] | undefined> };
declare const rawBody: string;
declare function reply(status: number): void;
declare function findOrderByPaymentId(paymentId: string): typeof order | undefined;
declare function deliverOnce(order: { id: string }): void;
declare function refreshInventoryFromYourBackend(): Promise<void>;
`;

function snippets(file: string): string[] {
  const text = readFileSync(join(ROOT, file), 'utf8');
  return [...text.matchAll(/^\s*```ts\n([\s\S]*?)^\s*```/gm)].map((match) => match[1]!);
}

function asModule(code: string): string {
  const lines = code.split('\n');
  const imports = lines.filter((line) => line.startsWith('import '));
  const body = lines.filter((line) => !line.startsWith('import '));
  return `${imports.join('\n')}\n${PRELUDE}\nasync function snippet() {\n${body.join('\n')}\n}\nvoid snippet;\n`;
}

describe('docs examples compile', () => {
  const cases = DOCS.flatMap((file) => snippets(file).map((code, index) => ({ name: `${file} #${index + 1}`, code })));

  it('the docs have ts examples', () => expect(cases.length).toBeGreaterThanOrEqual(4));

  it('every ts example type-checks against the built package', () => {
    rmSync(OUT, { recursive: true, force: true });
    mkdirSync(OUT, { recursive: true });
    const files = cases.map(({ code }, index) => {
      const path = join(OUT, `snippet${index}.ts`);
      writeFileSync(path, asModule(code));
      return path;
    });
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
      types: ['node'],
      strict: true,
      skipLibCheck: true,
      noEmit: true,
    };
    const program = ts.createProgram(files, options);
    const errors = ts
      .getPreEmitDiagnostics(program)
      .filter((diagnostic) => diagnostic.file && files.includes(diagnostic.file.fileName))
      .map((diagnostic) => `${diagnostic.file?.fileName}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`);
    expect(errors).toEqual([]);
  });
});

describe('API names in the docs exist', () => {
  const client = server.createXHubClient({ apiKey: 'k', apiSecret: 's' });
  const known = new Set([...Object.keys(server), ...Object.keys(web), ...Object.keys(client), 'buy', 'orderVerdict', 'getToken']);
  const API_NAME = /^(?:XHub\w+|Backend\w+|(?:create|get|list|cancel|expire|verify|check|mount|http|bridge|is)[A-Z]\w*)$/;

  for (const file of DOCS) {
    it(file, () => {
      const text = readFileSync(join(ROOT, file), 'utf8').replace(/^\s*```[\s\S]*?^\s*```/gm, '');
      const names = [...text.matchAll(/`([A-Za-z]+)`/g)].map((match) => match[1]!).filter((name) => API_NAME.test(name));
      const missing = [...new Set(names)].filter((name) => !known.has(name));
      expect(names.length).toBeGreaterThan(0);
      expect(missing).toEqual([]);
    });
  }
});
