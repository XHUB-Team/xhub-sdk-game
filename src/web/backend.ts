import { bridgeRequest } from './bridge.js';
import {
  BACKEND_ERROR_CODES,
  BackendError,
  type GameBackend,
  type OrderView,
  type PayMethod,
} from './types.js';

const TIMEOUT_MS = 20_000;
const STATES = ['new', 'payment_pending', 'paid', 'delivered', 'closed', 'refunded'];

function toOrder(body: unknown): OrderView {
  const o = body as Partial<OrderView> | null;
  const ok =
    typeof o?.orderId === 'string' &&
    typeof o.productId === 'string' &&
    typeof o.amountRub === 'string' &&
    typeof o.state === 'string' &&
    STATES.includes(o.state);
  if (!ok) throw new BackendError('NETWORK', 'unexpected order shape from the game backend');
  return o as OrderView;
}

function toError(body: unknown, unauthorized: boolean): BackendError {
  if (unauthorized) return new BackendError('UNAUTHORIZED');
  const e = body as { error?: unknown; message?: unknown } | null;
  const code = BACKEND_ERROR_CODES.find((c) => c === e?.error) ?? 'NETWORK';
  return new BackendError(code, typeof e?.message === 'string' ? e.message : code);
}

function until<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true });
    promise.then(resolve, reject);
  });
}

export interface HttpGameBackendOptions {
  baseUrl: string;
  getToken: () => string | Promise<string>;
}

export function httpGameBackend({ baseUrl, getToken }: HttpGameBackendOptions): GameBackend {
  const root = baseUrl.replace(/\/+$/, '');

  async function call(method: 'GET' | 'POST', path: string, body?: Record<string, string>): Promise<OrderView> {
    let res: Response;
    let parsed: unknown;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const token = await until(Promise.resolve().then(getToken), abort.signal);
      const headers: Record<string, string> = { authorization: `Bearer ${token}` };
      if (body) headers['content-type'] = 'application/json';
      res = await fetch(`${root}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: abort.signal,
      });
      parsed = await res.json().catch(() => null);
    } catch {
      throw new BackendError('NETWORK');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw toError(parsed, res.status === 401 || res.status === 403);
    return toOrder(parsed);
  }

  return {
    createOrder: (productId) => call('POST', '/orders', { productId }),
    pay: (orderId, method: PayMethod) => call('POST', `/orders/${encodeURIComponent(orderId)}/pay`, { method }),
    getOrder: (orderId) => call('GET', `/orders/${encodeURIComponent(orderId)}`),
  };
}

export function bridgeGameBackend(): GameBackend {
  async function call(action: 'create' | 'pay' | 'get', body: Record<string, string>): Promise<OrderView> {
    const reply = await bridgeRequest(action, body, TIMEOUT_MS);
    if (!reply) throw new BackendError('NETWORK');
    if (!reply.ok) throw toError(reply.body, reply.status === 401 || reply.status === 403);
    return toOrder(reply.body);
  }

  return {
    createOrder: (productId) => call('create', { productId }),
    pay: (orderId, method) => call('pay', { orderId, method }),
    getOrder: (orderId) => call('get', { orderId }),
  };
}
