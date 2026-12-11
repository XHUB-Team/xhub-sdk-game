import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(new URL('../../examples/unity/XHubPay.jslib', import.meta.url), 'utf8').replace(
  /\{\{\{[^}]*\}\}\}/g,
  '(function () {})',
);

function deliverThrough(json: string): unknown[] {
  const delivered: unknown[] = [];
  let library: { XHubSheetDeliver(ptr: string): void } | undefined;
  new Function('mergeInto', 'LibraryManager', 'UTF8ToString', 'window', SOURCE)(
    (_: unknown, lib: typeof library) => (library = lib),
    { library: {} },
    (ptr: string) => ptr,
    { XHubSheet: { deliver: (msg: unknown) => delivered.push(msg) } },
  );
  library!.XHubSheetDeliver(json);
  return delivered;
}

function deliverBeforeMount(json: string): string[] {
  const toUnity: string[] = [];
  let library: { XHubSheetDeliver(ptr: string): void } | undefined;
  const win: Record<string, unknown> = {};
  new Function('mergeInto', 'LibraryManager', 'UTF8ToString', 'window', SOURCE)(
    (_: unknown, lib: typeof library) => (library = lib),
    { library: {} },
    (ptr: string) => ptr,
    win,
  );
  win.XHubToUnity = (message: string) => toUnity.push(message);
  library!.XHubSheetDeliver(json);
  return toUnity;
}

const reply = (ok: boolean, bodyText: string) => JSON.stringify({ v: 1, type: 'reply', id: 7, ok, bodyText });

describe('XHubPay.jslib', () => {
  it('parses a JSON body into the reply', () => {
    expect(deliverThrough(reply(true, '{"orderId":"o1"}'))).toEqual([{ v: 1, type: 'reply', id: 7, ok: true, body: { orderId: 'o1' } }]);
  });

  it('turns an HTML 502 page into a failed reply with a null body', () => {
    expect(deliverThrough(reply(false, '<html>502 Bad Gateway</html>'))).toEqual([{ v: 1, type: 'reply', id: 7, ok: false, body: null }]);
  });

  it('turns a successful status with a non-JSON body into a failed reply', () => {
    expect(deliverThrough(reply(true, ''))).toEqual([{ v: 1, type: 'reply', id: 7, ok: false, body: null }]);
  });

  it('passes other messages through untouched', () => {
    expect(deliverThrough('{"v":1,"type":"close"}')).toEqual([{ v: 1, type: 'close' }]);
  });

  it('before the sheet is mounted an open is answered with closed failed NOT_MOUNTED, so Buy cannot stay busy', () => {
    expect(deliverBeforeMount('{"v":1,"type":"open","productId":"p","display":{"title":"t","description":""}}').map((m) => JSON.parse(m))).toEqual([
      { v: 1, type: 'closed', result: { status: 'failed', reason: 'NOT_MOUNTED' } },
    ]);
  });

  it('before the sheet is mounted other messages are dropped without an exception', () => {
    expect(deliverBeforeMount('{"v":1,"type":"resume"}')).toEqual([]);
    expect(deliverBeforeMount('{"v":1,"type":"close"}')).toEqual([]);
  });
});
