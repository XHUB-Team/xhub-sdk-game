import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CreatePaymentInput, XHubError, createXHubClient } from '../../src/server/index.js';
import { uuidV5 } from '../../src/server/uuid.js';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Reply = Response | 'network' | 'hang' | 'hangBody';

function fakeFetch(...replies: Reply[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    const reply = replies.shift() ?? 'network';
    if (reply === 'network') throw new TypeError('fetch failed');
    if (reply === 'hang') {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    }
    if (reply === 'hangBody') {
      const stream = new ReadableStream({
        start(controller) {
          init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
        },
      });
      return new Response(stream, { status: 200 });
    }
    return reply;
  });
  return calls;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const PAYMENT = {
  id: 'pay_1',
  status: 'pending',
  amount_rub: '170.00',
  external_id: 'order-1',
  payment_url: 'https://pay.x-hub.online/p/1',
  expires_at: '2026-12-09T12:15:00Z',
};

const INPUT: CreatePaymentInput = {
  orderId: 'order-1',
  amountRub: '170.00',
  method: 'sbp',
  description: 'Coin pack',
  customer: { id: 'player-7', registeredAt: '2026-01-02', phone: '+79001234567', email: 'player@example.com' },
  successUrl: 'https://game.example/done',
  webhookUrl: 'https://game.example/xhub/webhook',
};

const client = (over: { timeoutMs?: number } = {}) =>
  createXHubClient({
    apiKey: 'xh_test_key',
    apiSecret: 'secret',
    baseUrls: ['https://a.test/api/v1', 'https://b.test/api/v1', 'https://c.test/api/v1'],
    ...over,
  });

async function failure(promise: Promise<unknown>): Promise<XHubError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(XHubError);
    return error as XHubError;
  }
  throw new Error('expected XHubError');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('uuidV5', () => {
  it('matches the RFC 4122 reference value', () => {
    expect(uuidV5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });
});

describe('createPayment', () => {
  it('sends the API fields, keys and a UUID v5 Idempotency-Key from orderId', async () => {
    const calls = fakeFetch(json(201, PAYMENT));
    const payment = await client().createPayment({ ...INPUT, metadata: { sku: 'pack1' }, extra: { ttl_minutes: 15 } });
    expect(payment.id).toBe('pay_1');
    const call = calls[0]!;
    expect(call.url).toBe('https://a.test/api/v1/payments');
    expect(call.method).toBe('POST');
    expect(call.headers['X-Api-Key']).toBe('xh_test_key');
    expect(call.headers['X-Api-Secret']).toBe('secret');
    expect(call.headers['Idempotency-Key']).toBe(uuidV5('order-1'));
    expect(call.headers['Idempotency-Key']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(call.body).toEqual({
      ttl_minutes: 15,
      amount_rub: '170.00',
      external_id: 'order-1',
      payment_method: 'sbp',
      description: 'Coin pack',
      customer_id: 'player-7',
      customer_registered_at: '2026-01-02',
      client_phone: '+79001234567',
      client_email: 'player@example.com',
      success_url: 'https://game.example/done',
      webhook_url: 'https://game.example/xhub/webhook',
      metadata: { sku: 'pack1' },
    });
  });

  it('extra cannot override a checked field', async () => {
    const calls = fakeFetch(json(201, PAYMENT));
    await client().createPayment({ ...INPUT, extra: { amount_rub: '1.00' } });
    expect((calls[0]!.body as Record<string, unknown>).amount_rub).toBe('170.00');
  });

  it('a timeout while reading the body gives the same XHubError as a fetch timeout', async () => {
    fakeFetch('hangBody');
    const error = await failure(client({ timeoutMs: 20 }).createPayment(INPUT));
    expect(error).toMatchObject({ kind: 'unknown', code: 'TIMEOUT', status: 0, retryable: true });
  });

  it('timeout gives kind unknown, and the repeat sends the same key', async () => {
    const calls = fakeFetch('hang', 'hang', 'hang', json(200, PAYMENT));
    const timedOut = await failure(client({ timeoutMs: 20 }).createPayment(INPUT));
    expect(timedOut).toMatchObject({ kind: 'unknown', code: 'TIMEOUT', status: 0, retryable: true });
    await client().createPayment(INPUT);
    const keys = new Set(calls.map((c) => c.headers['Idempotency-Key']));
    expect(calls).toHaveLength(4);
    expect(keys).toEqual(new Set([uuidV5('order-1')]));
  });

  it('5xx gives kind unknown, retryAfter is read, and the address does not change', async () => {
    const calls = fakeFetch(
      json(503, { error: { code: 'PROVIDER_UNAVAILABLE', message: 'try later' } }, { 'retry-after': '30' }),
    );
    const error = await failure(client().createPayment(INPUT));
    expect(error).toMatchObject({ kind: 'unknown', status: 503, code: 'PROVIDER_UNAVAILABLE', retryAfter: 30, retryable: true });
    expect(calls.map((c) => c.url)).toEqual(['https://a.test/api/v1/payments']);
  });

  it('another orderId gets another key', async () => {
    const calls = fakeFetch(json(201, PAYMENT), json(201, { ...PAYMENT, id: 'pay_2', external_id: 'order-2' }));
    await client().createPayment(INPUT);
    await client().createPayment({ ...INPUT, orderId: 'order-2' });
    expect(calls[0]!.headers['Idempotency-Key']).not.toBe(calls[1]!.headers['Idempotency-Key']);
  });

  it('network failure moves the same request to the second, then third address', async () => {
    const calls = fakeFetch('network', 'network', json(201, PAYMENT));
    const payment = await client().createPayment(INPUT);
    expect(payment.id).toBe('pay_1');
    expect(calls.map((c) => c.url)).toEqual([
      'https://a.test/api/v1/payments',
      'https://b.test/api/v1/payments',
      'https://c.test/api/v1/payments',
    ]);
    expect(new Set(calls.map((c) => c.headers['Idempotency-Key'])).size).toBe(1);
    expect(new Set(calls.map((c) => JSON.stringify(c.body))).size).toBe(1);
  });

  it('all three addresses unreachable gives kind unknown NETWORK', async () => {
    fakeFetch('network', 'network', 'network');
    expect(await failure(client().createPayment(INPUT))).toMatchObject({ kind: 'unknown', code: 'NETWORK' });
  });

  it.each([
    ['amount as a number', { amountRub: 170 as unknown as string }],
    ['amount without kopecks', { amountRub: '170' }],
    ['amount with a comma', { amountRub: '170,00' }],
    ['empty phone', { customer: { ...INPUT.customer, phone: '' } }],
    ['empty email', { customer: { ...INPUT.customer, email: ' ' } }],
    ['no customer id', { customer: { ...INPUT.customer, id: undefined as unknown as string } }],
    ['no registeredAt', { customer: { ...INPUT.customer, registeredAt: '' } }],
    ['empty orderId', { orderId: '' }],
    ['empty description', { description: '' }],
    ['no webhookUrl', { webhookUrl: undefined as unknown as string }],
    ['unknown method', { method: 'cash' as unknown as 'sbp' }],
  ])('%s gives kind input without a request', async (_name, change) => {
    const calls = fakeFetch(json(201, PAYMENT));
    expect(await failure(client().createPayment({ ...INPUT, ...change }))).toMatchObject({
      kind: 'input',
      status: 0,
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it.each([
    [400, 'VALIDATION_ERROR', 'rejected'],
    [422, 'CLIENT_DATA_REQUIRED', 'rejected'],
    [404, 'PAYMENT_NOT_FOUND', 'rejected'],
    [409, 'IDEMPOTENCY_KEY_REUSED', 'rejected'],
    [502, 'PROVIDER_ERROR', 'rejected'],
    [401, 'UNAUTHORIZED', 'auth'],
    [403, 'SHOP_DISABLED', 'auth'],
    [429, 'RATE_LIMIT_EXCEEDED', 'unknown'],
    [500, 'INTERNAL_ERROR', 'unknown'],
    [503, 'PAYMENT_ROUTE_UNAVAILABLE', 'unknown'],
  ])('%i %s is %s', async (status, code, kind) => {
    fakeFetch(json(status, { error: { code, message: 'm', details: { missing_fields: ['client_email'] } } }));
    const error = await failure(client().createPayment(INPUT));
    expect(error).toMatchObject({ kind, status, code, message: 'm', retryable: kind === 'unknown' });
    expect(error.details).toEqual({ missing_fields: ['client_email'] });
  });

  it('an error answer that is not JSON still gives a code', async () => {
    fakeFetch(new Response('<html>Bad gateway</html>', { status: 502 }));
    expect(await failure(client().createPayment(INPUT))).toMatchObject({ kind: 'unknown', code: 'HTTP_502' });
  });
});

describe('answers are read softly', () => {
  it('keeps unknown fields and turns an unknown status into unknown with rawStatus', async () => {
    fakeFetch(json(200, { ...PAYMENT, status: 'on_hold', brand_new_field: { a: 1 } }));
    const payment = await client().getPayment('pay_1');
    expect(payment.status).toBe('unknown');
    expect(payment.rawStatus).toBe('on_hold');
    expect(payment.brand_new_field).toEqual({ a: 1 });
  });

  it('a 200 without the fields the package needs is BAD_RESPONSE, kind unknown', async () => {
    fakeFetch(json(200, { id: 'pay_1' }));
    expect(await failure(client().getPayment('pay_1'))).toMatchObject({ kind: 'unknown', code: 'BAD_RESPONSE' });
  });
});

describe('other endpoints', () => {
  it('getPayment and listPayments build the documented paths and query', async () => {
    const calls = fakeFetch(
      json(200, PAYMENT),
      json(200, { data: [PAYMENT], pagination: { page: 2, per_page: 50, total: 51, total_pages: 2 } }),
    );
    await client().getPayment('pay_1/../x');
    const page = await client().listPayments({ status: 'paid', perPage: 50, page: 2, shopId: 's1' });
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['GET', 'https://a.test/api/v1/payments/pay_1%2F..%2Fx'],
      ['GET', 'https://a.test/api/v1/payments?page=2&per_page=50&status=paid&shop_id=s1'],
    ]);
    expect(page.data[0]!.rawStatus).toBe('pending');
    expect(page.pagination.total).toBe(51);
    expect(calls.every((c) => c.headers['Idempotency-Key'] === undefined)).toBe(true);
  });

  it('getPaymentSbpLink returns the link or null, and 403 is auth', async () => {
    const calls = fakeFetch(
      json(200, { sbp_link: 'https://qr.nspk.ru/AS1' }),
      json(200, { sbp_link: null }),
      json(403, { error: { code: 'SBP_LINK_NOT_SUPPORTED', message: 'off' } }),
    );
    expect(await client().getPaymentSbpLink('pay_1')).toBe('https://qr.nspk.ru/AS1');
    expect(await client().getPaymentSbpLink('pay_1')).toBeNull();
    expect(await failure(client().getPaymentSbpLink('pay_1'))).toMatchObject({ kind: 'auth', code: 'SBP_LINK_NOT_SUPPORTED' });
    expect(calls[0]!.url).toBe('https://a.test/api/v1/payments/pay_1/sbp-link');
  });

  it('listPaymentMethods returns the array', async () => {
    const calls = fakeFetch(json(200, [{ method_id: 'm1', payment_method: 'sbp', required_fields: [] }]));
    expect(await client().listPaymentMethods()).toEqual([{ method_id: 'm1', payment_method: 'sbp', required_fields: [] }]);
    expect(calls[0]!.url).toBe('https://a.test/api/v1/payment-methods');
  });

  it('createRefund sends payment, reason, refundId as external_id and a key from refundId', async () => {
    const refund = { id: 'ref_1', payment_id: 'pay_1', status: 'requested', amount_rub: '50.00' };
    const calls = fakeFetch(json(201, refund), json(200, refund));
    await client().createRefund({ refundId: 'r-1', paymentId: 'pay_1', reason: 'player asked', amountRub: '50.00' });
    await client().createRefund({ refundId: 'r-1', paymentId: 'pay_1', reason: 'player asked', amountRub: '50.00' });
    expect(calls[0]!.url).toBe('https://a.test/api/v1/refunds');
    expect(calls[0]!.body).toEqual({ payment_id: 'pay_1', reason: 'player asked', external_id: 'r-1', amount_rub: '50.00' });
    expect(calls[0]!.headers['Idempotency-Key']).toBe(uuidV5('refund:r-1'));
    expect(calls[1]!.headers['Idempotency-Key']).toBe(calls[0]!.headers['Idempotency-Key']);
    expect(calls[0]!.headers['Idempotency-Key']).not.toBe(uuidV5('r-1'));
  });

  it('createRefund refuses a bad amount before the network', async () => {
    const calls = fakeFetch();
    expect(await failure(client().createRefund({ refundId: 'r', paymentId: 'p', reason: 'x', amountRub: '5' }))).toMatchObject({
      kind: 'input',
    });
    expect(calls).toHaveLength(0);
  });

  it('getRefund, listRefunds, cancelRefund and expireSandboxPayment use the documented paths', async () => {
    const refund = { id: 'ref_1', payment_id: 'pay_1', status: 'cancelled' };
    const calls = fakeFetch(
      json(200, refund),
      json(200, { data: [refund], pagination: { page: 1, per_page: 20, total: 1, total_pages: 1 } }),
      json(200, refund),
      json(200, { status: 'expired', expired_at: '2026-12-09T12:00:00.000Z' }),
    );
    await client().getRefund('ref_1');
    await client().listRefunds({ paymentId: 'pay_1', externalId: 'r-1', status: 'completed' });
    await client().cancelRefund('ref_1');
    expect(await client().expireSandboxPayment('pay_1')).toEqual({ status: 'expired', expired_at: '2026-12-09T12:00:00.000Z' });
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['GET', 'https://a.test/api/v1/refunds/ref_1'],
      ['GET', 'https://a.test/api/v1/refunds?status=completed&payment_id=pay_1&external_id=r-1'],
      ['POST', 'https://a.test/api/v1/refunds/ref_1/cancel'],
      ['POST', 'https://a.test/api/v1/sandbox/payments/pay_1/expire'],
    ]);
  });

  it('defaults to the main address, then the two reserve ones', async () => {
    const calls = fakeFetch('network', 'network', json(200, PAYMENT));
    await createXHubClient({ apiKey: 'k', apiSecret: 's' }).getPayment('pay_1');
    expect(calls.map((c) => new URL(c.url).host)).toEqual(['api.x-hub.online', 'api2.x-hub.online', 'api3.x-hub.online']);
  });
});
