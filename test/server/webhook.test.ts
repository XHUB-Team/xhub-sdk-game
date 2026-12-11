import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { XHubWebhookError, verifyWebhook } from '../../src/server/index.js';

const SECRET = 'whsec_test';
const NOW = new Date('2026-12-09T12:00:00.000Z');
const BODY = JSON.stringify({ event: 'payment.status_changed', payment_id: 'pay_1', status: 'paid' });

function sign(body: string, timestamp: string, secret = SECRET): string {
  return 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

function headers(over: Record<string, string | undefined> = {}, body = BODY): Record<string, string | undefined> {
  const timestamp = over['x-webhook-timestamp'] ?? NOW.toISOString();
  return {
    'x-webhook-id': '5b3fa1e2-9c8d-4f16-8a7b-b2e6f0c9d123',
    'x-webhook-timestamp': timestamp,
    'x-webhook-signature': sign(body, timestamp),
    ...over,
  };
}

function code(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(XHubWebhookError);
    return (error as XHubWebhookError).code;
  }
  throw new Error('expected XHubWebhookError');
}

describe('verifyWebhook', () => {
  it('accepts a genuine webhook and returns id, event and payment', () => {
    expect(verifyWebhook({ rawBody: BODY, headers: headers(), secret: SECRET, now: NOW })).toEqual({
      webhookId: '5b3fa1e2-9c8d-4f16-8a7b-b2e6f0c9d123',
      event: 'payment.status_changed',
      paymentId: 'pay_1',
    });
  });

  it('matches header names without regard to case and takes a Buffer body', () => {
    const h = headers();
    const upper = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toUpperCase(), v]));
    expect(verifyWebhook({ rawBody: Buffer.from(BODY), headers: upper, secret: SECRET, now: NOW }).paymentId).toBe('pay_1');
  });

  it('rejects a signature made with another secret', () => {
    const h = headers({ 'x-webhook-signature': sign(BODY, NOW.toISOString(), 'other') });
    expect(code(() => verifyWebhook({ rawBody: BODY, headers: h, secret: SECRET, now: NOW }))).toBe('BAD_SIGNATURE');
  });

  it('rejects a body changed by one byte', () => {
    const changed = BODY.replace('pay_1', 'pay_2');
    expect(code(() => verifyWebhook({ rawBody: changed, headers: headers(), secret: SECRET, now: NOW }))).toBe(
      'BAD_SIGNATURE',
    );
  });

  it('rejects a timestamp older than 5 minutes even with a valid signature', () => {
    const old = new Date(NOW.getTime() - 5 * 60_000 - 1).toISOString();
    expect(code(() => verifyWebhook({ rawBody: BODY, headers: headers({ 'x-webhook-timestamp': old }), secret: SECRET, now: NOW }))).toBe(
      'STALE_TIMESTAMP',
    );
  });

  it('rejects a timestamp more than 5 minutes in the future', () => {
    const future = new Date(NOW.getTime() + 5 * 60_000 + 1).toISOString();
    expect(code(() => verifyWebhook({ rawBody: BODY, headers: headers({ 'x-webhook-timestamp': future }), secret: SECRET, now: NOW }))).toBe(
      'STALE_TIMESTAMP',
    );
  });

  it('accepts a timestamp exactly 5 minutes away', () => {
    const edge = new Date(NOW.getTime() - 5 * 60_000).toISOString();
    expect(verifyWebhook({ rawBody: BODY, headers: headers({ 'x-webhook-timestamp': edge }), secret: SECRET, now: NOW }).event).toBe(
      'payment.status_changed',
    );
  });

  for (const name of ['x-webhook-id', 'x-webhook-timestamp', 'x-webhook-signature']) {
    it(`rejects a webhook without ${name}`, () => {
      const h = headers();
      delete h[name];
      expect(code(() => verifyWebhook({ rawBody: BODY, headers: h, secret: SECRET, now: NOW }))).toBe('MISSING_HEADER');
    });
  }

  it('rejects a signature of another length without throwing RangeError', () => {
    const h = headers({ 'x-webhook-signature': 'sha256=abc' });
    expect(code(() => verifyWebhook({ rawBody: BODY, headers: h, secret: SECRET, now: NOW }))).toBe('BAD_SIGNATURE');
  });

  it('rejects a timestamp that is not a date', () => {
    const h = headers({ 'x-webhook-timestamp': 'yesterday' });
    expect(code(() => verifyWebhook({ rawBody: BODY, headers: h, secret: SECRET, now: NOW }))).toBe('BAD_TIMESTAMP');
  });

  for (const [label, body] of [
    ['not JSON', 'not json'],
    ['JSON null', 'null'],
    ['without event', JSON.stringify({ payment_id: 'pay_1' })],
    ['with a non-string event', JSON.stringify({ event: 5 })],
  ] as const) {
    it(`rejects a correctly signed body ${label} with BAD_BODY`, () => {
      expect(code(() => verifyWebhook({ rawBody: body, headers: headers({}, body), secret: SECRET, now: NOW }))).toBe('BAD_BODY');
    });
  }

  it('tells a body that is not JSON from a body without event', () => {
    const message = (body: string) => {
      try {
        verifyWebhook({ rawBody: body, headers: headers({}, body), secret: SECRET, now: NOW });
      } catch (error) {
        return (error as XHubWebhookError).message;
      }
      return '';
    };
    expect(message('not json')).toBe('webhook body is not JSON');
    expect(message('{}')).toBe('webhook body has no event');
  });

  it('returns a null payment for events without one', () => {
    const body = JSON.stringify({ event: 'gateway.status_changed', status: 'down' });
    expect(verifyWebhook({ rawBody: body, headers: headers({}, body), secret: SECRET, now: NOW }).paymentId).toBeNull();
  });
});
