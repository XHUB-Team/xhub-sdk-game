import { createHash, createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { XHubError, type CreatePaymentInput, type Payment } from '@xhub/game-sdk/server';
import { createApp, type AppDeps } from '../../examples/node/server.js';

const SECRET = 'whsec_test';

interface FakeXHub {
  created: CreatePaymentInput[];
  status: string;
  readFails: number;
  createPayment(input: CreatePaymentInput): Promise<Payment>;
  getPayment(id: string): Promise<Payment>;
}

function fakeXHub(): FakeXHub {
  let last: CreatePaymentInput | undefined;
  const fake: FakeXHub = {
    created: [],
    status: 'pending',
    readFails: 0,
    async createPayment(input) {
      fake.created.push(input);
      last = input;
      return payment('pending');
    },
    async getPayment() {
      if (fake.readFails > 0) {
        fake.readFails--;
        throw new XHubError({ kind: 'unknown', status: 0, code: 'NETWORK', message: 'down' });
      }
      return payment(fake.status);
    },
  };
  const payment = (status: string): Payment => ({
    id: 'pay_1',
    status: status as Payment['status'],
    rawStatus: status,
    amount_rub: last!.amountRub,
    external_id: last!.orderId,
    payment_url: 'https://pay.x-hub.online/p/pay_1',
  });
  return fake;
}

let base: string;
let xhub: FakeXHub;
let dataFile: string;
const servers: Server[] = [];

async function listen(over: Partial<AppDeps> = {}): Promise<string> {
  const handle = createApp({ client: xhub, webhookSecret: SECRET, publicUrl: 'https://game.example', dataFile, ...over });
  const s = createServer((req, res) => void handle(req, res));
  servers.push(s);
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

beforeEach(async () => {
  xhub = fakeXHub();
  dataFile = join(mkdtempSync(join(tmpdir(), 'xhub-example-')), 'data.json');
  base = await listen();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => (s.closeAllConnections(), s.close(() => resolve())))));
});

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function player(): Promise<string> {
  const res = await call('POST', '/api/players', undefined, { phone: '+79001234567', email: 'p@example.com' });
  return res.body.token;
}

async function webhook(paymentId = 'pay_1', secret = SECRET) {
  const raw = JSON.stringify({ event: 'payment.status_changed', payment_id: paymentId, status: 'paid' });
  const timestamp = new Date().toISOString();
  const signature = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex');
  const res = await fetch(`${base}/webhook`, {
    method: 'POST',
    headers: { 'x-webhook-id': 'wh_1', 'x-webhook-timestamp': timestamp, 'x-webhook-signature': signature },
    body: raw,
  });
  return res.status;
}

async function pendingOrder() {
  const token = await player();
  const order = await call('POST', '/api/orders', token, { productId: 'gems_100' });
  await call('POST', `/api/orders/${order.body.orderId}/pay`, token, { method: 'sbp' });
  return { token, orderId: order.body.orderId as string };
}

const gems = async (token: string) => (await call('GET', '/api/me', token)).body.gems;

describe('example backend', () => {
  it('E1: the price comes from the server catalog, not from the game', async () => {
    const token = await player();
    const order = await call('POST', '/api/orders', token, { productId: 'gems_100', amountRub: '1.00' });
    expect(order.body.amountRub).toBe('10.00');
    await call('POST', `/api/orders/${order.body.orderId}/pay`, token, { method: 'sbp', amountRub: '1.00' });
    expect(xhub.created.map((c) => c.amountRub)).toEqual(['10.00']);
  });

  it('a product id that is a prototype key is an unknown product', async () => {
    const token = await player();
    for (const productId of ['constructor', '__proto__', 'toString']) {
      const res = await call('POST', '/api/orders', token, { productId });
      expect(res).toMatchObject({ status: 400, body: { error: 'UNKNOWN_PRODUCT' } });
    }
  });

  it('E2: two webhooks for one payment deliver once', async () => {
    const { token } = await pendingOrder();
    xhub.status = 'paid';
    expect(await webhook()).toBe(200);
    expect(await webhook()).toBe(200);
    expect(await gems(token)).toBe(100);
  });

  it('E3: X-Hub down while the webhook comes in: 503, the redelivery delivers', async () => {
    const { token } = await pendingOrder();
    xhub.status = 'paid';
    xhub.readFails = 1;
    expect(await webhook()).toBe(503);
    expect((await call('GET', '/api/me', token)).body.gems).toBe(100);
    expect(await webhook()).toBe(200);
    expect(await gems(token)).toBe(100);
  });

  it('E3: a webhook with a wrong signature is refused and changes nothing', async () => {
    const { token } = await pendingOrder();
    xhub.status = 'paid';
    expect(await webhook('pay_1', 'not-the-secret')).toBe(401);
    xhub.readFails = 100;
    expect(await gems(token)).toBe(0);
  });

  it('E4: another player cannot see or pay my order', async () => {
    const { orderId } = await pendingOrder();
    const stranger = await player();
    expect((await call('GET', `/api/orders/${orderId}`, stranger)).status).toBe(404);
    expect((await call('POST', `/api/orders/${orderId}/pay`, stranger, { method: 'sbp' })).status).toBe(404);
    expect((await call('GET', `/api/orders/${orderId}`)).status).toBe(401);
  });

  it('E5: an expired order paid later is delivered on the next check', async () => {
    const { token, orderId } = await pendingOrder();
    xhub.status = 'expired';
    expect((await call('GET', `/api/orders/${orderId}`, token)).body.state).toBe('closed');
    xhub.status = 'paid';
    expect(await gems(token)).toBe(100);
    expect((await call('GET', `/api/orders/${orderId}`, token)).body.state).toBe('delivered');
  });

  it('unknown on create keeps the order and repeats the same request', async () => {
    const token = await player();
    const order = await call('POST', '/api/orders', token, { productId: 'gems_550' });
    const create = xhub.createPayment;
    xhub.createPayment = async () => {
      throw new XHubError({ kind: 'unknown', status: 0, code: 'TIMEOUT', message: 'no answer' });
    };
    const first = await call('POST', `/api/orders/${order.body.orderId}/pay`, token, { method: 'card' });
    expect(first).toEqual({ status: 503, body: { error: 'PAYMENT_STATUS_UNKNOWN' } });
    xhub.createPayment = create;
    const second = await call('POST', `/api/orders/${order.body.orderId}/pay`, token, { method: 'sbp' });
    expect(second.body.state).toBe('payment_pending');
    expect(xhub.created.map((c) => [c.orderId, c.method])).toEqual([[order.body.orderId, 'card']]);
  });

  it('a foreign payment (other amount) delivers nothing', async () => {
    const { token } = await pendingOrder();
    xhub.status = 'paid';
    const read = xhub.getPayment;
    xhub.getPayment = async (id) => ({ ...(await read(id)), amount_rub: '1.00' });
    expect(await webhook()).toBe(200);
    expect(await gems(token)).toBe(0);
  });
  it('a request path that is not a URL gets 400 and the process lives on', async () => {
    for (const target of ['//', '///', '//?x', '//[', '//%']) {
      const head = await new Promise<string>((resolve) => {
        const socket = connect(Number(new URL(base).port), '127.0.0.1', () => socket.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
        let out = '';
        socket.on('data', (d) => (out += d)).on('close', () => resolve(out.split('\r\n')[0] ?? ''));
      });
      expect(head).toMatch(/^HTTP\/1\.1 (400|404) /);
    }
    expect((await call('GET', '/return')).status).toBe(200);
  });

  it('a missing static file is 404, not a crash', async () => {
    const gone = new URL('file:///nonexistent/xhub/index.js');
    const url = await listen({ staticFiles: { '/sdk/web.js': ['text/javascript', gone] } });
    const res = await fetch(`${url}/sdk/web.js`);
    expect(res.status).toBe(404);
    expect((await call('GET', '/return')).status).toBe(200);
  });

  it('a body over 16 KB is refused while it is still being sent', async () => {
    const answered = await new Promise<number | string>((resolve) => {
      const req = request(`${base}/api/players`, { method: 'POST', headers: { 'content-type': 'application/json' } });
      req.on('response', (res) => resolve(res.statusCode ?? 0));
      req.on('error', () => resolve('error'));
      req.write(Buffer.alloc(20_000, 97));
      setTimeout(() => resolve('no answer'), 1500);
    });
    expect(answered).toBe(413);
  });

  it('two pays of one order at once make one payment; the second does not close the order', async () => {
    const token = await player();
    const order = await call('POST', '/api/orders', token, { productId: 'gems_100' });
    const create = xhub.createPayment;
    let calls = 0;
    xhub.createPayment = async (input) => {
      calls++;
      if (calls > 1) throw new XHubError({ kind: 'rejected', status: 409, code: 'IDEMPOTENCY_CONFLICT', message: 'busy' });
      await new Promise((r) => setTimeout(r, 300));
      return create(input);
    };
    const path = `/api/orders/${order.body.orderId}/pay`;
    const first = call('POST', path, token, { method: 'sbp' });
    await new Promise((r) => setTimeout(r, 20));
    const second = await call('POST', path, token, { method: 'sbp' });
    expect((await first).body.state).toBe('payment_pending');
    expect(second.status).toBe(200);
    expect((await call('GET', `/api/orders/${order.body.orderId}`, token)).body.state).toBe('payment_pending');
  });

  it('an order closed as failed is not read from X-Hub again', async () => {
    const { token } = await pendingOrder();
    xhub.status = 'failed';
    await gems(token);
    let reads = 0;
    const read = xhub.getPayment;
    xhub.getPayment = async (id) => (reads++, read(id));
    await gems(token);
    await gems(token);
    expect(reads).toBe(0);
  });

  it('an order closed as expired is read only within a day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { token } = await pendingOrder();
    xhub.status = 'expired';
    await gems(token);
    let reads = 0;
    const read = xhub.getPayment;
    xhub.getPayment = async (id) => (reads++, read(id));
    await gems(token);
    expect(reads).toBe(1);
    vi.setSystemTime(Date.now() + 25 * 3_600_000);
    await gems(token);
    expect(reads).toBe(1);
  });

  it('open orders are read in parallel, not one after another', async () => {
    const token = await player();
    for (let i = 0; i < 5; i++) {
      const order = await call('POST', '/api/orders', token, { productId: 'gems_100' });
      await call('POST', `/api/orders/${order.body.orderId}/pay`, token, { method: 'sbp' });
    }
    const read = xhub.getPayment;
    xhub.getPayment = async (id) => (await new Promise((r) => setTimeout(r, 200)), read(id));
    const started = Date.now();
    await gems(token);
    expect(Date.now() - started).toBeLessThan(600);
  });

  it('a product removed from the catalog delivers nothing and keeps the order open for a retry', async () => {
    const token = 'tok';
    const id = '00000000-0000-4000-8000-000000000001';
    writeFileSync(
      dataFile,
      JSON.stringify({
        players: { p1: { id: 'p1', createdAt: '2026-01-01T00:00:00Z', phone: '+79001234567', email: 'p@example.com', gems: 0 } },
        tokens: { [createHash('sha256').update(token).digest('hex')]: 'p1' },
        orders: { [id]: { orderId: id, playerId: 'p1', productId: 'gems_gone', amountRub: '10.00', state: 'payment_pending', paymentId: 'pay_1' } },
      }),
    );
    xhub.getPayment = async () => ({
      id: 'pay_1', status: 'paid', rawStatus: 'paid', amount_rub: '10.00', external_id: id, payment_url: 'https://pay.x-hub.online/p/pay_1',
    });
    base = await listen();
    const url = base;
    const res = await fetch(`${url}/api/orders/${id}`, { headers: { authorization: `Bearer ${token}` } });
    const order = (await res.json()) as { state: string };
    expect(order.state).toBe('payment_pending');
    expect(await webhook()).toBe(503);
  });

  it('a stale paid answer after refunded does not deliver and does not overwrite the refund', async () => {
    const { token, orderId } = await pendingOrder();
    xhub.status = 'paid';
    const read = xhub.getPayment;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    xhub.getPayment = async (id) => {
      const answer = await read(id);
      if (first) {
        first = false;
        await gate;
      }
      return answer;
    };
    const slow = call('GET', `/api/orders/${orderId}`, token);
    await new Promise((r) => setTimeout(r, 50));
    xhub.status = 'refunded';
    expect(await webhook()).toBe(200);
    release();
    await slow;
    expect((await call('GET', `/api/orders/${orderId}`, token)).body.state).toBe('refunded');
    expect(await gems(token)).toBe(0);
  });

  it('a pay that waits behind a failed pay runs its own request instead of inheriting the failure', async () => {
    const token = await player();
    const order = await call('POST', '/api/orders', token, { productId: 'gems_100' });
    const create = xhub.createPayment;
    let calls = 0;
    xhub.createPayment = async (input) => {
      calls++;
      if (calls === 1) {
        await new Promise((r) => setTimeout(r, 150));
        throw new XHubError({ kind: 'unknown', status: 0, code: 'NETWORK', message: 'down' });
      }
      return create(input);
    };
    const path = `/api/orders/${order.body.orderId}/pay`;
    const first = call('POST', path, token, { method: 'sbp' });
    await new Promise((r) => setTimeout(r, 20));
    const second = await call('POST', path, token, { method: 'sbp' });
    expect(await first).toMatchObject({ status: 503, body: { error: 'PAYMENT_STATUS_UNKNOWN' } });
    expect(second).toMatchObject({ status: 200, body: { state: 'payment_pending' } });
    expect(calls).toBe(2);
  });

  it('a pay that arrives while an older one is still queued waits for the whole queue', async () => {
    const token = await player();
    const order = await call('POST', '/api/orders', token, { productId: 'gems_100' });
    let running = 0;
    let most = 0;
    xhub.createPayment = async () => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 150));
      running--;
      throw new XHubError({ kind: 'unknown', status: 0, code: 'NETWORK', message: 'down' });
    };
    const path = `/api/orders/${order.body.orderId}/pay`;
    const a = call('POST', path, token, { method: 'sbp' });
    await new Promise((r) => setTimeout(r, 20));
    const b = call('POST', path, token, { method: 'sbp' });
    await new Promise((r) => setTimeout(r, 200));
    const c = call('POST', path, token, { method: 'sbp' });
    await Promise.all([a, b, c]);
    expect(most).toBe(1);
  });

  it('a refused payment does not overwrite an order that left `new` meanwhile', async () => {
    const token = 'tok';
    const id = '00000000-0000-4000-8000-000000000002';
    writeFileSync(
      dataFile,
      JSON.stringify({
        players: { p1: { id: 'p1', createdAt: '2026-01-01T00:00:00Z', phone: '+79001234567', email: 'p@example.com', gems: 0 } },
        tokens: { [createHash('sha256').update(token).digest('hex')]: 'p1' },
        orders: { [id]: { orderId: id, playerId: 'p1', productId: 'gems_100', amountRub: '10.00', state: 'new', paymentId: 'pay_1' } },
      }),
    );
    xhub.status = 'paid';
    xhub.getPayment = async () => ({
      id: 'pay_1', status: 'paid', rawStatus: 'paid', amount_rub: '10.00', external_id: id, payment_url: 'https://pay.x-hub.online/p/pay_1',
    });
    xhub.createPayment = async () => {
      await new Promise((r) => setTimeout(r, 150));
      throw new XHubError({ kind: 'rejected', status: 400, code: 'BAD', message: 'no' });
    };
    base = await listen();
    const pay = call('POST', `/api/orders/${id}/pay`, token, { method: 'sbp' });
    await new Promise((r) => setTimeout(r, 30));
    expect(await webhook()).toBe(200);
    expect((await pay).status).toBe(502);
    expect((await call('GET', `/api/orders/${id}`, token)).body.state).toBe('delivered');
  });

  it('a static file that cannot be read for another reason is 500, not 404', async () => {
    const dir = new URL(`file://${mkdtempSync(join(tmpdir(), 'xhub-static-'))}/`);
    const url = await listen({ staticFiles: { '/sdk/web.js': ['text/javascript', dir] } });
    const res = await fetch(`${url}/sdk/web.js`);
    expect(res).toMatchObject({ status: 500 });
    expect(await res.json()).toEqual({ error: 'INTERNAL' });
  });

  it('a refused oversized body: the answer says the connection closes and the server then closes it', async () => {
    const port = Number(new URL(base).port);
    const out = await new Promise<{ head: string; closedByServer: boolean }>((resolve) => {
      const socket = connect(port, '127.0.0.1', () => {
        socket.write('POST /api/players HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n');
        const chunk = 'a'.repeat(4096);
        socket.write(`${(4096).toString(16)}\r\n${chunk}\r\n`.repeat(6));
      });
      let head = '';
      socket.on('data', (d) => (head += d));
      socket.on('close', () => resolve({ head, closedByServer: true }));
      socket.on('error', () => {});
      setTimeout(() => (socket.destroy(), resolve({ head, closedByServer: false })), 2000);
    });
    expect(out.head).toMatch(/^HTTP\/1\.1 413 /);
    expect(out.head.toLowerCase()).toContain('connection: close');
    expect(out.closedByServer).toBe(true);
  });

  it('a body that declares its size over the limit is refused before any of it arrives', async () => {
    const port = Number(new URL(base).port);
    const head = await new Promise<string>((resolve) => {
      const socket = connect(port, '127.0.0.1', () => socket.write('POST /api/players HTTP/1.1\r\nHost: x\r\nContent-Length: 1000000\r\n\r\n'));
      let out = '';
      socket.on('data', (d) => (out += d));
      socket.on('error', () => {});
      setTimeout(() => (socket.destroy(), resolve(out)), 700);
    });
    expect(head).toMatch(/^HTTP\/1\.1 413 /);
  });

  it('after the limit is passed the request stops being read, drops its listener and is destroyed once the answer is out', async () => {
    const handle = createApp({ client: xhub, webhookSecret: SECRET, publicUrl: 'https://game.example', dataFile });
    const req = Object.assign(new EventEmitter(), { headers: {}, url: '/api/players', method: 'POST', pause: vi.fn(), destroy: vi.fn() });
    const res = Object.assign(new EventEmitter(), { writeHead: vi.fn(() => res), end: vi.fn() });
    const done = handle(req as never, res as never);
    req.emit('data', Buffer.alloc(20_000));
    await done;
    expect(req.pause).toHaveBeenCalledTimes(1);
    expect(req.listenerCount('data')).toBe(0);
    expect(res.writeHead).toHaveBeenCalledWith(413, expect.objectContaining({ connection: 'close' }));
    expect(req.destroy).not.toHaveBeenCalled();
    res.emit('finish');
    expect(req.destroy).toHaveBeenCalledTimes(1);
  });

  it('every order answer carries the server time, so the sheet can count the life of the link on the server clock', async () => {
    const { token, orderId } = await pendingOrder();
    const before = Date.now();
    const order = (await call('GET', `/api/orders/${orderId}`, token)).body;
    expect(Date.parse(order.serverTime)).toBeGreaterThanOrEqual(before - 1);
    expect(Date.parse(order.serverTime)).toBeLessThanOrEqual(Date.now() + 1);
  });
});
