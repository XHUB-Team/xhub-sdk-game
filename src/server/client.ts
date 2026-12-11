import { XHubError, errorKind, inputError } from './errors.js';
import {
  type CreatePaymentInput,
  type Page,
  type Payment,
  type PaymentMethod,
  type Refund,
  badResponse,
  parsePage,
  parsePayment,
  parseRefund,
} from './types.js';
import { uuidV5 } from './uuid.js';

export const DEFAULT_BASE_URLS = [
  'https://api.x-hub.online/api/v1',
  'https://api2.x-hub.online/api/v1',
  'https://api3.x-hub.online/api/v1',
];

export interface XHubClientOptions {
  apiKey: string;
  apiSecret: string;
  baseUrls?: string[];
  timeoutMs?: number;
}

export interface ListPaymentsQuery {
  page?: number;
  perPage?: number;
  status?: string;
  from?: string;
  to?: string;
  shopId?: string;
}

export interface ListRefundsQuery {
  page?: number;
  perPage?: number;
  status?: string;
  paymentId?: string;
  externalId?: string;
}

export interface CreateRefundInput {
  refundId: string;
  paymentId: string;
  reason: string;
  amountRub?: string;
}

export type XHubClient = ReturnType<typeof createXHubClient>;

const AMOUNT = /^\d+\.\d{2}$/;
const METHODS: readonly PaymentMethod[] = ['sbp', 'card', 'sberpay'];

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw inputError(`${field} must be a non-empty string`);
  return value;
}

function paymentBody(input: CreatePaymentInput): Record<string, unknown> {
  if (typeof input.amountRub !== 'string' || !AMOUNT.test(input.amountRub)) {
    throw inputError('amountRub must be a string like "170.00"');
  }
  if (!METHODS.includes(input.method)) throw inputError(`method must be one of ${METHODS.join(', ')}`);
  const customer: Partial<CreatePaymentInput['customer']> = input.customer ?? {};
  const body: Record<string, unknown> = {
    ...input.extra,
    amount_rub: input.amountRub,
    external_id: requireText(input.orderId, 'orderId'),
    payment_method: input.method,
    description: requireText(input.description, 'description'),
    customer_id: requireText(customer.id, 'customer.id'),
    customer_registered_at: requireText(customer.registeredAt, 'customer.registeredAt'),
    client_phone: requireText(customer.phone, 'customer.phone'),
    client_email: requireText(customer.email, 'customer.email'),
    success_url: requireText(input.successUrl, 'successUrl'),
    webhook_url: requireText(input.webhookUrl, 'webhookUrl'),
  };
  if (input.metadata !== undefined) body.metadata = input.metadata;
  return body;
}

function queryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, String(value));
  const text = query.toString();
  return text ? `?${text}` : '';
}

const id = (value: string, field: string) => encodeURIComponent(requireText(value, field));

export function createXHubClient(options: XHubClientOptions) {
  const baseUrls = options.baseUrls ?? DEFAULT_BASE_URLS;
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (baseUrls.length === 0) throw inputError('baseUrls must not be empty');

  function transportError(error: unknown): XHubError {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    return new XHubError({
      kind: 'unknown',
      status: 0,
      code: timeout ? 'TIMEOUT' : 'NETWORK',
      message: timeout ? `no answer in ${timeoutMs} ms` : String(error),
    });
  }

  async function send(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<unknown> {
    const headers: Record<string, string> = { 'X-Api-Key': options.apiKey, 'X-Api-Secret': options.apiSecret };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let lastError: XHubError | undefined;
    for (const base of baseUrls) {
      let response: Response;
      try {
        response = await fetch(base + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        lastError = transportError(error);
        continue;
      }
      return read(response);
    }
    throw lastError!;
  }

  async function read(response: Response): Promise<unknown> {
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      throw transportError(error);
    }
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (response.ok) {
      if (json === undefined) throw badResponse(response.status, 'answer is not JSON');
      return json;
    }
    const error = (json as { error?: { code?: unknown; message?: unknown; details?: unknown } } | undefined)?.error;
    const code = typeof error?.code === 'string' ? error.code : `HTTP_${response.status}`;
    const retryAfter = Number(response.headers.get('retry-after'));
    throw new XHubError({
      kind: errorKind(response.status, code),
      status: response.status,
      code,
      message: typeof error?.message === 'string' ? error.message : `X-Hub answered ${response.status}`,
      details: error?.details,
      ...(response.headers.has('retry-after') && Number.isFinite(retryAfter) ? { retryAfter } : {}),
    });
  }

  return {
    async createPayment(input: CreatePaymentInput): Promise<Payment> {
      const body = paymentBody(input);
      return parsePayment(await send('POST', '/payments', body, uuidV5(input.orderId)));
    },
    async getPayment(paymentId: string): Promise<Payment> {
      return parsePayment(await send('GET', `/payments/${id(paymentId, 'paymentId')}`));
    },
    async listPayments(query: ListPaymentsQuery = {}): Promise<Page<Payment>> {
      const qs = queryString({
        page: query.page,
        per_page: query.perPage,
        status: query.status,
        from: query.from,
        to: query.to,
        shop_id: query.shopId,
      });
      return parsePage(await send('GET', `/payments${qs}`), parsePayment);
    },
    async getPaymentSbpLink(paymentId: string): Promise<string | null> {
      const raw = (await send('GET', `/payments/${id(paymentId, 'paymentId')}/sbp-link`)) as { sbp_link?: unknown };
      if (typeof raw?.sbp_link !== 'string' && raw?.sbp_link !== null) throw badResponse(200, 'sbp-link: no sbp_link');
      return raw.sbp_link;
    },
    async listPaymentMethods(): Promise<Record<string, unknown>[]> {
      const raw = await send('GET', '/payment-methods');
      if (!Array.isArray(raw)) throw badResponse(200, 'payment-methods: not an array');
      return raw as Record<string, unknown>[];
    },
    async createRefund(input: CreateRefundInput): Promise<Refund> {
      const body: Record<string, unknown> = {
        payment_id: requireText(input.paymentId, 'paymentId'),
        reason: requireText(input.reason, 'reason'),
        external_id: requireText(input.refundId, 'refundId'),
      };
      if (input.amountRub !== undefined) {
        if (typeof input.amountRub !== 'string' || !AMOUNT.test(input.amountRub)) {
          throw inputError('amountRub must be a string like "50.00"');
        }
        body.amount_rub = input.amountRub;
      }
      return parseRefund(await send('POST', '/refunds', body, uuidV5(`refund:${input.refundId}`)));
    },
    async getRefund(refundId: string): Promise<Refund> {
      return parseRefund(await send('GET', `/refunds/${id(refundId, 'refundId')}`));
    },
    async listRefunds(query: ListRefundsQuery = {}): Promise<Page<Refund>> {
      const qs = queryString({
        page: query.page,
        per_page: query.perPage,
        status: query.status,
        payment_id: query.paymentId,
        external_id: query.externalId,
      });
      return parsePage(await send('GET', `/refunds${qs}`), parseRefund);
    },
    async cancelRefund(refundId: string): Promise<Refund> {
      return parseRefund(await send('POST', `/refunds/${id(refundId, 'refundId')}/cancel`));
    },
    async expireSandboxPayment(paymentId: string): Promise<{ status: string; expired_at: string }> {
      const raw = await send('POST', `/sandbox/payments/${id(paymentId, 'paymentId')}/expire`);
      return raw as { status: string; expired_at: string };
    },
  };
}
