import { BackendError, type BackendErrorCode, type BuyResult, type GameBackend, type OrderView, type PayMethod } from './types.js';

const POLL_FAST_MS = 2_000;
const POLL_SLOW_MS = 5_000;
const FAST_FOR_MS = 2 * 60_000;
const AFTER_EXPIRY_MS = 60_000;
const NO_EXPIRY_LIMIT_MS = 16 * 60_000;

export type Screen = 'pick' | 'opening' | 'waiting' | 'blocked' | 'success' | 'closed' | 'timeout' | 'offline' | 'unavailable';

export interface FlowView {
  screen: Screen;
  method: PayMethod;
  busy: boolean;
  amountRub: string | null;
  reason: string;
}

export interface PayTab {
  go(url: string): void;
  close(): void;
}

export interface FlowDeps {
  backend: GameBackend;
  productId: string;
  isAllowedUrl(url: string): boolean;
  openTab(): PayTab | null;
  openUrl(url: string): void;
  onPaid(orderId: string): void;
  render(): void;
  now(): number;
  isVisible(): boolean;
}

export interface Flow {
  view: FlowView;
  pay(): void;
  setMethod(method: PayMethod): void;
  reopen(): void;
  retry(): void;
  resume(): void;
  stop(): BuyResult;
}

const RETRYABLE: readonly BackendErrorCode[] = ['NETWORK', 'PAYMENT_STATUS_UNKNOWN'];

export function startFlow(deps: FlowDeps): Flow {
  const view: FlowView = { screen: 'pick', method: 'sbp', busy: true, amountRub: null, reason: '' };
  let order: OrderView | null = null;
  let lastStep: 'create' | 'pay' = 'create';
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let waitStarted = 0;
  let deadline = 0;
  let receivedAt = 0;
  let linkLifeMs: number | null = null;
  let epoch = 0;
  let paidSent = false;
  let stopped = false;
  let polling = false;
  let refunded = false;

  function go(screen: Screen): void {
    if (stopped) return;
    view.screen = screen;
    deps.render();
  }

  function fail(err: unknown): void {
    const code = err instanceof BackendError ? err.code : 'NETWORK';
    view.reason = code;
    view.busy = false;
    if (RETRYABLE.includes(code)) return go('offline');
    if (code === 'ORDER_CLOSED') return go('closed');
    go('unavailable');
  }

  async function create(): Promise<void> {
    lastStep = 'create';
    epoch++;
    polling = false;
    clearTimeout(pollTimer);
    order = null;
    view.busy = true;
    view.amountRub = null;
    go('pick');
    try {
      order = await deps.backend.createOrder(deps.productId);
    } catch (err) {
      return fail(err);
    }
    view.amountRub = order.amountRub;
    view.busy = false;
    go('pick');
  }

  async function startPayment(): Promise<void> {
    if (!order) return;
    lastStep = 'pay';
    const tab = deps.openTab();
    view.busy = true;
    go('opening');
    let next: OrderView;
    try {
      next = await deps.backend.pay(order.orderId, view.method);
    } catch (err) {
      tab?.close();
      return fail(err);
    }
    if (stopped) return tab?.close();
    order = next;
    receivedAt = deps.now();
    linkLifeMs = linkLife(next, receivedAt);
    view.busy = false;
    const url = next.paymentUrl ?? '';
    if (!deps.isAllowedUrl(url)) {
      tab?.close();
      view.reason = 'BAD_PAYMENT_URL';
      return go('unavailable');
    }
    if (!tab) return go('blocked');
    tab.go(url);
    wait();
  }

  function wait(): void {
    waitStarted = deps.now();
    polling = true;
    deadline = linkLifeMs === null ? waitStarted + NO_EXPIRY_LIMIT_MS : receivedAt + linkLifeMs + AFTER_EXPIRY_MS;
    go('waiting');
    schedule();
  }

  function schedule(delay?: number): void {
    clearTimeout(pollTimer);
    if (stopped || !polling) return;
    const ms = delay ?? (deps.now() - waitStarted < FAST_FOR_MS ? POLL_FAST_MS : POLL_SLOW_MS);
    pollTimer = setTimeout(() => void poll(), ms);
  }

  async function poll(): Promise<void> {
    if (!order || stopped || !polling) return;
    if (!deps.isVisible()) return;
    const last = deps.now() >= deadline;
    const mine = epoch;
    const polled = order.orderId;
    try {
      const next = await deps.backend.getOrder(polled);
      if (next.orderId === polled && mine === epoch) apply(next);
    } catch {
    }
    if (stopped || !polling || mine !== epoch) return;
    if (!last) return schedule();
    polling = false;
    if (view.screen === 'waiting') go('timeout');
  }

  function apply(next: OrderView): void {
    if (stopped || !polling) return;
    if (next.state === 'paid' || next.state === 'delivered') {
      polling = false;
      if (!paidSent) {
        paidSent = true;
        deps.onPaid(next.orderId);
      }
      return go('success');
    }
    refunded = next.state === 'refunded';
    if (refunded) polling = false;
    if (next.state === 'closed' || next.state === 'refunded') go('closed');
  }

  void create();

  return {
    view,
    pay() {
      if (!order || view.busy) return;
      void startPayment();
    },
    setMethod(method) {
      if (view.screen === 'pick') view.method = method;
    },
    reopen() {
      const url = order?.paymentUrl;
      if (!url || !deps.isAllowedUrl(url)) return;
      deps.openUrl(url);
      if (view.screen === 'blocked') wait();
    },
    retry() {
      if (lastStep === 'pay' && order && view.screen === 'offline') return void startPayment();
      void create();
    },
    resume() {
      if (polling) schedule(0);
    },
    stop() {
      const result = resultOf(view, order, refunded, linkLifeMs !== null && deps.now() - receivedAt >= linkLifeMs);
      stopped = true;
      clearTimeout(pollTimer);
      return result;
    },
  };
}

function linkLife(order: OrderView, receivedAt: number): number | null {
  const expires = order.expiresAt ? Date.parse(order.expiresAt) : NaN;
  if (Number.isNaN(expires)) return null;
  const server = order.serverTime ? Date.parse(order.serverTime) : NaN;
  if (!Number.isNaN(server)) return expires - server;
  return expires > receivedAt ? expires - receivedAt : null;
}

function resultOf(view: FlowView, order: OrderView | null, refunded: boolean, linkExpired: boolean): BuyResult {
  const orderId = order?.orderId;
  const id = orderId ? { orderId } : {};
  switch (view.screen) {
    case 'success':
      return { status: 'paid', ...id };
    case 'closed': {
      const late = !refunded && linkExpired;
      return late ? { status: 'closed', ...id, late_possible: true } : { status: 'closed', ...id };
    }
    case 'timeout':
      return { status: 'closed', ...id, late_possible: true };
    case 'offline':
    case 'unavailable':
      return { status: 'failed', ...id, reason: view.reason };
    default:
      return { status: 'cancelled', ...id };
  }
}
