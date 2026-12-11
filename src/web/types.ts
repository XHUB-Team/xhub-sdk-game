export type PayMethod = 'sbp' | 'card';

export type OrderState = 'new' | 'payment_pending' | 'paid' | 'delivered' | 'closed' | 'refunded';

export interface OrderView {
  orderId: string;
  productId: string;
  amountRub: string;
  state: OrderState;
  paymentUrl?: string;
  expiresAt?: string;
  serverTime?: string;
}

export interface GameBackend {
  createOrder(productId: string): Promise<OrderView>;
  pay(orderId: string, method: PayMethod): Promise<OrderView>;
  getOrder(orderId: string): Promise<OrderView>;
}

export const BACKEND_ERROR_CODES = [
  'UNKNOWN_PRODUCT',
  'ALREADY_OWNED',
  'TOO_MANY_ORDERS',
  'ORDER_CLOSED',
  'PAYMENT_CREATE_FAILED',
  'PAYMENT_STATUS_UNKNOWN',
  'UNAUTHORIZED',
  'NETWORK',
] as const;

export type BackendErrorCode = (typeof BACKEND_ERROR_CODES)[number];

export class BackendError extends Error {
  readonly code: BackendErrorCode;

  constructor(code: BackendErrorCode, message: string = code) {
    super(message);
    this.name = 'BackendError';
    this.code = code;
  }
}

export interface BuyResult {
  status: 'paid' | 'closed' | 'cancelled' | 'failed' | 'busy';
  orderId?: string;
  reason?: string;
  late_possible?: boolean;
}

export interface ProductDisplay {
  title: string;
  description: string;
}

export type Locale = 'ru' | 'en';
export type Theme = 'dark' | 'light' | 'auto';

export type BridgeIn =
  | { v: 1; type: 'open'; productId: string; display: ProductDisplay }
  | { v: 1; type: 'reply'; id: number; ok: boolean; status?: number; body: unknown }
  | { v: 1; type: 'resume' }
  | { v: 1; type: 'close' };

export type BridgeOut =
  | { v: 1; type: 'request'; id: number; action: 'create' | 'pay' | 'get'; body: Record<string, string> }
  | { v: 1; type: 'open_url'; url: string }
  | { v: 1; type: 'paid'; orderId: string }
  | { v: 1; type: 'closed'; result: BuyResult };

declare global {
  interface Window {
    XHubSheet?: { deliver(msg: BridgeIn): void };
    XHubHost?: { post(json: string): void };
  }
}
