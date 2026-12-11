import type { XHubClient } from './client.js';
import { inputError } from './errors.js';
import type { Payment } from './types.js';

export type Verdict = 'paid' | 'pending' | 'closed' | 'refunded' | 'foreign';

export interface OrderVerdict {
  verdict: Verdict;
  payment: Payment;
}

function kopecks(amount: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match) return null;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

export function orderVerdict(payment: Payment, order: { orderId: string; amountRub: string }): Verdict {
  const amount = kopecks(payment.amount_rub);
  if (payment.external_id !== order.orderId || amount === null || amount !== kopecks(order.amountRub)) {
    return 'foreign';
  }
  switch (payment.status) {
    case 'paid':
    case 'settled':
      return 'paid';
    case 'expired':
    case 'failed':
    case 'cancelled':
      return 'closed';
    case 'refunded':
      return 'refunded';
    default:
      return 'pending';
  }
}

export async function checkOrderPayment(
  client: Pick<XHubClient, 'getPayment'>,
  order: { paymentId: string; orderId: string; amountRub: string },
): Promise<OrderVerdict> {
  if (kopecks(order.amountRub) === null) throw inputError('amountRub must be a string like "170.00"');
  const payment = await client.getPayment(order.paymentId);
  return { verdict: orderVerdict(payment, order), payment };
}
