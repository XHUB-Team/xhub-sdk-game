import { XHubError } from './errors.js';

export const PAYMENT_STATUSES = [
  'pending',
  'processing',
  'paid',
  'amount_mismatch',
  'settled',
  'expired',
  'cancelled',
  'failed',
  'refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type PaymentMethod = 'sbp' | 'card' | 'sberpay';

export interface CreatePaymentInput {
  orderId: string;
  amountRub: string;
  method: PaymentMethod;
  description: string;
  customer: {
    id: string;
    registeredAt: string;
    phone: string;
    email: string;
  };
  successUrl: string;
  webhookUrl: string;
  metadata?: Record<string, string>;
  extra?: Record<string, unknown>;
}

export interface Payment {
  id: string;
  status: PaymentStatus | 'unknown';
  rawStatus: string;
  amount_rub: string;
  external_id?: string | null;
  payment_url?: string;
  expires_at?: string;
  [field: string]: unknown;
}

export interface Refund {
  id: string;
  payment_id: string;
  status: string;
  amount_rub?: string;
  [field: string]: unknown;
}

export interface Pagination {
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
}

export interface Page<T> {
  data: T[];
  pagination: Pagination;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function badResponse(status: number, message: string): XHubError {
  return new XHubError({ kind: 'unknown', status, code: 'BAD_RESPONSE', message });
}

function requireStrings(raw: unknown, fields: string[], what: string, status: number): Record<string, unknown> {
  if (!isObject(raw)) throw badResponse(status, `${what}: not an object`);
  for (const field of fields) {
    if (typeof raw[field] !== 'string') throw badResponse(status, `${what}: no string field ${field}`);
  }
  return raw;
}

export function parsePayment(raw: unknown, status = 200): Payment {
  const obj = requireStrings(raw, ['id', 'status', 'amount_rub'], 'payment', status);
  const rawStatus = obj.status as string;
  const known = (PAYMENT_STATUSES as readonly string[]).includes(rawStatus);
  return { ...obj, status: known ? (rawStatus as PaymentStatus) : 'unknown', rawStatus } as Payment;
}

export function parseRefund(raw: unknown, status = 200): Refund {
  return requireStrings(raw, ['id', 'payment_id', 'status'], 'refund', status) as Refund;
}

export function parsePage<T>(raw: unknown, item: (raw: unknown, status: number) => T, status = 200): Page<T> {
  if (!isObject(raw) || !Array.isArray(raw.data) || !isObject(raw.pagination)) {
    throw badResponse(status, 'list: no data array or pagination');
  }
  return { ...raw, data: raw.data.map((one) => item(one, status)), pagination: raw.pagination as unknown as Pagination };
}
