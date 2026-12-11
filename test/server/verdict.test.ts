import { describe, expect, it } from 'vitest';
import { type Payment, XHubError, checkOrderPayment } from '../../src/server/index.js';

const ORDER = { paymentId: 'pay_1', orderId: 'order-1', amountRub: '170.00' };

function clientWith(fields: Partial<Payment> & Record<string, unknown>) {
  const reads: string[] = [];
  const payment = {
    id: 'pay_1',
    status: 'paid',
    rawStatus: String(fields.status ?? 'paid'),
    amount_rub: '170.00',
    external_id: 'order-1',
    ...fields,
  } as Payment;
  return {
    reads,
    client: {
      async getPayment(id: string) {
        reads.push(id);
        return payment;
      },
    },
  };
}

describe('checkOrderPayment', () => {
  it.each([
    ['paid', 'paid'],
    ['settled', 'paid'],
    ['pending', 'pending'],
    ['processing', 'pending'],
    ['amount_mismatch', 'pending'],
    ['unknown', 'pending'],
    ['expired', 'closed'],
    ['failed', 'closed'],
    ['cancelled', 'closed'],
    ['refunded', 'refunded'],
  ] as const)('status %s of this order gives %s', async (status, verdict) => {
    const { client, reads } = clientWith({ status });
    const result = await checkOrderPayment(client, ORDER);
    expect(result.verdict).toBe(verdict);
    expect(reads).toEqual(['pay_1']);
  });

  it('a paid payment of another order is foreign', async () => {
    const { client } = clientWith({ external_id: 'order-2' });
    expect((await checkOrderPayment(client, ORDER)).verdict).toBe('foreign');
  });

  it('a paid payment without external_id is foreign', async () => {
    const { client } = clientWith({ external_id: null });
    expect((await checkOrderPayment(client, ORDER)).verdict).toBe('foreign');
  });

  it('a paid payment for another amount is foreign', async () => {
    const { client } = clientWith({ amount_rub: '1.70' });
    expect((await checkOrderPayment(client, ORDER)).verdict).toBe('foreign');
  });

  it('the same amount written differently is not foreign', async () => {
    const { client } = clientWith({ amount_rub: '170.0' });
    expect((await checkOrderPayment(client, ORDER)).verdict).toBe('paid');
  });

  it('a bad order amount is refused before the read', async () => {
    const { client, reads } = clientWith({});
    await expect(checkOrderPayment(client, { ...ORDER, amountRub: 'abc' })).rejects.toBeInstanceOf(XHubError);
    expect(reads).toEqual([]);
  });

  it('a failed read is thrown as is, so the webhook can answer 503', async () => {
    const error = new XHubError({ kind: 'unknown', status: 0, code: 'NETWORK', message: 'down' });
    const client = {
      async getPayment(): Promise<Payment> {
        throw error;
      },
    };
    await expect(checkOrderPayment(client, ORDER)).rejects.toBe(error);
  });
});
