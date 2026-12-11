import { afterEach, describe, expect, it, vi } from 'vitest';
import { bridgeGameBackend, httpGameBackend } from '../../src/web/backend.js';
import { BackendError } from '../../src/web/types.js';

const ORDER = { orderId: 'ord/1', productId: 'gems_100', amountRub: '170.00', state: 'new' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('httpGameBackend', () => {
  it('speaks the protocol: paths, bearer token, no amount in the body', async () => {
    const seen: { url: string; method: string; auth: string | null; body: unknown }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push({
        url,
        method: init.method ?? 'GET',
        auth: new Headers(init.headers).get('authorization'),
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(JSON.stringify(ORDER), { status: 200 });
    });
    const backend = httpGameBackend({ baseUrl: 'https://game.example/api/', getToken: async () => 'tok' });
    await backend.createOrder('gems_100');
    await backend.pay('ord/1', 'card');
    await backend.getOrder('ord/1');
    expect(seen).toEqual([
      { url: 'https://game.example/api/orders', method: 'POST', auth: 'Bearer tok', body: { productId: 'gems_100' } },
      { url: 'https://game.example/api/orders/ord%2F1/pay', method: 'POST', auth: 'Bearer tok', body: { method: 'card' } },
      { url: 'https://game.example/api/orders/ord%2F1', method: 'GET', auth: 'Bearer tok', body: null },
    ]);
  });

  it('a hanging getToken ends with NETWORK after the same timeout as the request', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const backend = httpGameBackend({ baseUrl: 'https://g.test', getToken: () => new Promise<string>(() => {}) });
    const outcome = backend.createOrder('p').then(
      () => 'resolved',
      (e: BackendError) => e.code,
    );
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await outcome).toBe('NETWORK');
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('a fetch that never answers ends with NETWORK at the deadline', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    const backend = httpGameBackend({ baseUrl: 'https://g.test', getToken: () => 'tok' });
    const outcome = backend.getOrder('o').then(() => 'resolved', (e: BackendError) => e.code);
    await vi.advanceTimersByTimeAsync(21_000);
    expect(await outcome).toBe('NETWORK');
    vi.useRealTimers();
  });

  it('a body that stops after the headers ends with NETWORK at the deadline', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      json: () => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    }));
    const backend = httpGameBackend({ baseUrl: 'https://g.test', getToken: () => 'tok' });
    const outcome = backend.getOrder('o').then(() => 'resolved', (e: BackendError) => e.code);
    await vi.advanceTimersByTimeAsync(21_000);
    expect(await outcome).toBe('NETWORK');
    vi.useRealTimers();
  });

  it('leaves no timer behind after a finished call', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(ORDER), { status: 200 }));
    const backend = httpGameBackend({ baseUrl: 'https://g.test', getToken: () => 'tok' });
    await backend.createOrder('p');
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('maps failures to BackendError codes', async () => {
    const backend = httpGameBackend({ baseUrl: 'https://game.example', getToken: () => 'tok' });
    const answer = (status: number, body: unknown) =>
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));
    const code = async () => backend.createOrder('x').catch((e: BackendError) => e.code);

    answer(409, { error: 'ALREADY_OWNED', message: 'owned' });
    expect(await code()).toBe('ALREADY_OWNED');
    answer(401, { error: 'WHATEVER' });
    expect(await code()).toBe('UNAUTHORIZED');
    answer(500, { error: 'SOMETHING_NEW' });
    expect(await code()).toBe('NETWORK');
    answer(200, { orderId: 'x' });
    expect(await code()).toBe('NETWORK');
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    expect(await code()).toBe('NETWORK');
  });
});

describe('bridgeGameBackend', () => {
  it('sends requests through XHubHost and resolves by reply id', async () => {
    const posted: { id: number; action: string; body: unknown }[] = [];
    const win: Partial<Window> = {
      XHubHost: {
        post(json: string) {
          const msg = JSON.parse(json);
          posted.push(msg);
          const reply = msg.action === 'get' ? { v: 1, type: 'reply', id: msg.id, ok: false, body: { error: 'ORDER_CLOSED' } } : { v: 1, type: 'reply', id: msg.id, ok: true, body: ORDER };
          queueMicrotask(() => win.XHubSheet?.deliver(reply as never));
        },
      },
    };
    vi.stubGlobal('window', win);
    const backend = bridgeGameBackend();
    expect(await backend.createOrder('gems_100')).toEqual(ORDER);
    await backend.pay('ord/1', 'sbp');
    await expect(backend.getOrder('ord/1')).rejects.toMatchObject({ code: 'ORDER_CLOSED' });
    expect(posted.map((m) => [m.action, m.body])).toEqual([
      ['create', { productId: 'gems_100' }],
      ['pay', { orderId: 'ord/1', method: 'sbp' }],
      ['get', { orderId: 'ord/1' }],
    ]);
    expect(posted.every((m) => (m as unknown as { v: number }).v === 1)).toBe(true);
  });

  it('a missing reply becomes NETWORK after the timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { XHubHost: { post() {} } });
    const pending = bridgeGameBackend().getOrder('ord/1').catch((e: BackendError) => e.code);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await pending).toBe('NETWORK');
    vi.useRealTimers();
  });

  it('a reply with status 401 or 403 is UNAUTHORIZED whatever the body says; other statuses follow the body', async () => {
    const answers: { status?: number; body: unknown }[] = [
      { status: 401, body: { error: 'WHATEVER' } },
      { status: 403, body: null },
      { status: 409, body: { error: 'ALREADY_OWNED' } },
      { status: 500, body: '<html>' },
      { body: { error: 'ALREADY_OWNED' } },
    ];
    let next = 0;
    const win: Partial<Window> = {
      XHubHost: {
        post(json: string) {
          const msg = JSON.parse(json);
          const { status, body } = answers[next++]!;
          queueMicrotask(() => win.XHubSheet?.deliver({ v: 1, type: 'reply', id: msg.id, ok: false, status, body } as never));
        },
      },
    };
    vi.stubGlobal('window', win);
    const backend = bridgeGameBackend();
    const codes: string[] = [];
    for (let i = 0; i < answers.length; i++) codes.push(await backend.getOrder('o').then(() => 'ok', (e: BackendError) => e.code));
    expect(codes).toEqual(['UNAUTHORIZED', 'UNAUTHORIZED', 'ALREADY_OWNED', 'NETWORK', 'ALREADY_OWNED']);
  });
});
