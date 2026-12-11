import { describe, expect, it } from 'vitest';
import { DEFAULT_BASE_URLS, PAYMENT_STATUSES, orderVerdict, type Payment } from '../../src/server/index.js';

const ORDER = { orderId: 'order-1', amountRub: '170.00' };
const payment = (status: string, over: Partial<Payment> = {}) =>
  ({ id: 'pay_1', status, amount_rub: '170.00', external_id: 'order-1', ...over }) as Payment;

describe('DEFAULT_BASE_URLS', () => {
  it('lists the main address and the reserves, all https', () => {
    expect(DEFAULT_BASE_URLS.length).toBeGreaterThanOrEqual(3);
    for (const url of DEFAULT_BASE_URLS) expect(url).toMatch(/^https:\/\/api\d?\.x-hub\.online/);
  });
});

describe('PAYMENT_STATUSES', () => {
  it('has every status the verdict table names', () => {
    for (const status of ['pending', 'processing', 'paid', 'settled', 'expired', 'failed', 'cancelled', 'refunded', 'amount_mismatch']) {
      expect(PAYMENT_STATUSES).toContain(status);
    }
  });
});

describe('orderVerdict', () => {
  it.each([
    ['paid', 'paid'],
    ['settled', 'paid'],
    ['pending', 'pending'],
    ['amount_mismatch', 'pending'],
    ['expired', 'closed'],
    ['refunded', 'refunded'],
  ])('status %s gives %s', (status, verdict) => {
    expect(orderVerdict(payment(status), ORDER)).toBe(verdict);
  });

  it('is foreign for another order or another amount', () => {
    expect(orderVerdict(payment('paid', { external_id: 'other' }), ORDER)).toBe('foreign');
    expect(orderVerdict(payment('paid', { amount_rub: '170.01' }), ORDER)).toBe('foreign');
  });
});
