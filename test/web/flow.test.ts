import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFlow, type FlowDeps, type PayTab } from '../../src/web/flow.js';
import { BackendError, type GameBackend, type OrderView } from '../../src/web/types.js';
import { isAllowedPaymentUrl } from '../../src/web/urls.js';

const ORDER: OrderView = { orderId: 'ord_1', productId: 'gems_100', amountRub: '170.00', state: 'new' };
const PAY_URL = 'https://pay.x-hub.online/p/pay_1';

function setup(
  over: { pay?: Partial<OrderView> | Error; tab?: boolean; create?: Error; polled?: Partial<OrderView>; payGate?: Promise<void>; skewMs?: number; getGate?: (call: number) => Promise<void> | undefined; payLater?: Partial<OrderView> } = {},
) {
  const calls = { get: 0, created: 0, paid_calls: 0, opened: [] as string[], tabClosed: 0, paid: [] as string[] };
  let state: OrderView['state'] = 'payment_pending';
  const backend: GameBackend = {
    createOrder: vi.fn(async () => {
      if (over.create) throw over.create;
      return { ...ORDER, orderId: calls.created++ === 0 ? ORDER.orderId : 'ord_2' };
    }),
    pay: vi.fn(async (orderId: string) => {
      await over.payGate;
      if (over.pay instanceof Error) throw over.pay;
      const again = calls.paid_calls++ > 0 && over.payLater;
      return { ...ORDER, orderId, state: 'payment_pending' as const, paymentUrl: PAY_URL, ...(again || over.pay) };
    }),
    getOrder: vi.fn(async () => {
      calls.get++;
      await over.getGate?.(calls.get);
      return { ...ORDER, state, ...over.polled };
    }),
  };
  let visible = true;
  const tab: PayTab = { go: (url) => calls.opened.push(url), close: () => calls.tabClosed++ };
  const deps: FlowDeps = {
    backend,
    productId: 'gems_100',
    isAllowedUrl: (url) => isAllowedPaymentUrl(url),
    openTab: () => (over.tab === false ? null : tab),
    openUrl: (url) => calls.opened.push(url),
    onPaid: (id) => calls.paid.push(id),
    render: () => {},
    now: () => Date.now() + (over.skewMs ?? 0),
    isVisible: () => visible,
  };
  const flow = startFlow(deps);
  return {
    flow,
    backend,
    calls,
    setState: (s: OrderView['state']) => (state = s),
    setVisible: (v: boolean) => (visible = v),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('flow', () => {
  it('shows the amount from the order and never sends one', async () => {
    const { flow, backend } = setup();
    expect(flow.view.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.view.amountRub).toBe('170.00');
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    expect(backend.pay).toHaveBeenCalledWith('ord_1', 'sbp');
    expect(backend.createOrder).toHaveBeenCalledWith('gems_100');
  });

  it('opens the payment page in the tab and polls until paid', async () => {
    const { flow, calls, setState } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.opened).toEqual([PAY_URL]);
    expect(flow.view.screen).toBe('waiting');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls.get).toBe(1);
    setState('paid');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flow.view.screen).toBe('success');
    expect(calls.paid).toEqual(['ord_1']);
    expect(flow.stop()).toEqual({ status: 'paid', orderId: 'ord_1' });
  });

  it('polls every 2 s for the first 2 min, then every 5 s', async () => {
    const { flow, calls } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls.get).toBe(60);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls.get).toBeLessThanOrEqual(63);
    expect(calls.get).toBeGreaterThanOrEqual(62);
  });

  it('stops at expiresAt plus 60 s with closed and late_possible', async () => {
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const { flow, calls } = setup({ pay: { expiresAt } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(11 * 60_000 - 5_000);
    expect(flow.view.screen).toBe('waiting');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(flow.view.screen).toBe('timeout');
    const polls = calls.get;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls.get).toBe(polls);
    expect(flow.stop()).toEqual({ status: 'closed', orderId: 'ord_1', late_possible: true });
  });

  it('without expiresAt stops after 16 min', async () => {
    const { flow } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(16 * 60_000 - 5_000);
    expect(flow.view.screen).toBe('waiting');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(flow.view.screen).toBe('timeout');
  });

  it('does not poll while hidden and polls at once when visible again', async () => {
    const { flow, calls, setVisible } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setVisible(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls.get).toBe(0);
    setVisible(true);
    flow.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.get).toBe(1);
  });

  it('closed order ends with closed', async () => {
    const { flow, setState } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('closed');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flow.view.screen).toBe('closed');
    expect(flow.stop()).toEqual({ status: 'closed', orderId: 'ord_1' });
  });

  it('a payment URL on a foreign host is never opened: failed BAD_PAYMENT_URL', async () => {
    const { flow, calls } = setup({ pay: { paymentUrl: 'https://evil.example/p' } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.opened).toEqual([]);
    expect(calls.tabClosed).toBe(1);
    expect(flow.view.screen).toBe('unavailable');
    flow.reopen();
    expect(calls.opened).toEqual([]);
    expect(flow.stop()).toEqual({ status: 'failed', orderId: 'ord_1', reason: 'BAD_PAYMENT_URL' });
  });

  it('a blocked tab shows the blocked screen; reopen opens the page and waits', async () => {
    const { flow, calls } = setup({ tab: false });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.view.screen).toBe('blocked');
    flow.reopen();
    expect(calls.opened).toEqual([PAY_URL]);
    expect(flow.view.screen).toBe('waiting');
  });

  it('backend refusal ends with failed and the code', async () => {
    const { flow } = setup({ create: new BackendError('ALREADY_OWNED') });
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.view.screen).toBe('unavailable');
    expect(flow.stop()).toEqual({ status: 'failed', reason: 'ALREADY_OWNED' });
  });

  it('network failure on pay closes the tab, retry pays again', async () => {
    const { flow, calls, backend } = setup({ pay: new BackendError('NETWORK') });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.view.screen).toBe('offline');
    expect(calls.tabClosed).toBe(1);
    flow.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(backend.pay).toHaveBeenCalledTimes(2);
    expect(backend.createOrder).toHaveBeenCalledTimes(1);
  });

  it('closing before paying is cancelled', async () => {
    const { flow } = setup();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.stop()).toEqual({ status: 'cancelled', orderId: 'ord_1' });
  });

  it('a poll that returns another order does not apply its result', async () => {
    const { flow, calls, setState } = setup({ polled: { orderId: 'ord_other' } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('paid');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls.get).toBe(1);
    expect(flow.view.screen).toBe('waiting');
    expect(calls.paid).toEqual([]);
  });

  it('a refunded order ends the wait with closed', async () => {
    const { flow, setState } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('refunded');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flow.view.screen).toBe('closed');
    expect(flow.stop()).toEqual({ status: 'closed', orderId: 'ord_1' });
  });

  it('stop while pay is in flight closes the tab and never opens the page', async () => {
    let release!: () => void;
    const payGate = new Promise<void>((resolve) => (release = resolve));
    const { flow, calls } = setup({ payGate });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.stop()).toEqual({ status: 'cancelled', orderId: 'ord_1' });
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.tabClosed).toBe(1);
    expect(calls.opened).toEqual([]);
  });
  it('after a long time in the background one last check runs before timeout: a paid order is success', async () => {
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const { flow, calls, setState, setVisible } = setup({ pay: { expiresAt } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setVisible(false);
    await vi.advanceTimersByTimeAsync(2_100);
    setState('paid');
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    setVisible(true);
    flow.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(flow.view.screen).toBe('success');
    expect(calls.paid).toEqual(['ord_1']);
  });

  it('the last check before timeout does not rescue an unpaid order', async () => {
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const { flow, setVisible } = setup({ pay: { expiresAt } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setVisible(false);
    await vi.advanceTimersByTimeAsync(2_100);
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    setVisible(true);
    flow.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(flow.view.screen).toBe('timeout');
  });

  it('closed from the backend before the deadline keeps polling: a late payment turns it into success', async () => {
    const { flow, calls, setState } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('closed');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flow.view.screen).toBe('closed');
    setState('delivered');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(flow.view.screen).toBe('success');
    expect(calls.paid).toEqual(['ord_1']);
    expect(flow.stop()).toEqual({ status: 'paid', orderId: 'ord_1' });
  });

  it('closed keeps polling only until the deadline', async () => {
    const { flow, calls, setState } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('closed');
    await vi.advanceTimersByTimeAsync(17 * 60_000);
    expect(flow.view.screen).toBe('closed');
    const polls = calls.get;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls.get).toBe(polls);
  });

  it('closed after the link expired carries late_possible; refunded does not', async () => {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const { flow, setState } = setup({ pay: { expiresAt } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(61_000);
    setState('closed');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(flow.view.screen).toBe('closed');
    expect(flow.stop()).toEqual({ status: 'closed', orderId: 'ord_1', late_possible: true });
  });

  it('closed before the link expired has no late_possible', async () => {
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const { flow, setState } = setup({ pay: { expiresAt } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('closed');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flow.stop()).toEqual({ status: 'closed', orderId: 'ord_1' });
  });

  it('refunded stops the polling for good', async () => {
    const { flow, calls, setState } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('refunded');
    await vi.advanceTimersByTimeAsync(2_000);
    const polls = calls.get;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls.get).toBe(polls);
  });

  it('a method picked while pay is in flight does not change the shown method', async () => {
    let release!: () => void;
    const payGate = new Promise<void>((resolve) => (release = resolve));
    const { flow, backend } = setup({ payGate });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    flow.setMethod('card');
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(backend.pay).toHaveBeenCalledWith('ord_1', 'sbp');
    expect(flow.view.method).toBe('sbp');
  });

  it('resume on the closed screen polls again: a late payment after a stay in the background turns it into success', async () => {
    const { flow, calls, setState, setVisible } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('closed');
    await vi.advanceTimersByTimeAsync(2_100);
    expect(flow.view.screen).toBe('closed');
    setVisible(false);
    await vi.advanceTimersByTimeAsync(5_000);
    setVisible(true);
    flow.resume();
    setState('paid');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls.paid).toEqual(['ord_1']);
    expect(flow.view.screen).toBe('success');
  });

  it('a stale last poll of the old order does not cut the new order short after retry from closed', async () => {
    const expiresAt = new Date(Date.now() - 120_000).toISOString();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { flow, setState } = setup({ pay: { expiresAt }, payLater: {}, getGate: (call) => (call === 1 ? gate : undefined) });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('closed');
    await vi.advanceTimersByTimeAsync(2_000);
    flow.retry();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.view.screen).toBe('waiting');
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.view.screen).toBe('waiting');
  });

  it('a device clock far ahead of the server does not end the wait at once (no server time: a fresh link is never expired)', async () => {
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const { flow } = setup({ pay: { expiresAt }, skewMs: 60 * 60_000 });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_600);
    expect(flow.view.screen).toBe('waiting');
  });

  it('the deadline follows the server time of the order, not the device clock', async () => {
    const serverNow = Date.now();
    const expiresAt = new Date(serverNow + 15 * 60_000).toISOString();
    const { flow } = setup({ pay: { expiresAt, serverTime: new Date(serverNow).toISOString() }, skewMs: 10 * 60_000 });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(6 * 60_000 + 60_000);
    expect(flow.view.screen).toBe('waiting');
    await vi.advanceTimersByTimeAsync(9 * 60_000 + 60_000);
    expect(flow.view.screen).toBe('timeout');
  });

  it('a closed order with a device clock ahead of the server has no late_possible while the link is still alive', async () => {
    const serverNow = Date.now();
    const expiresAt = new Date(serverNow + 15 * 60_000).toISOString();
    const { flow, setState } = setup({ pay: { expiresAt, serverTime: new Date(serverNow).toISOString() }, skewMs: 20 * 60_000 });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('closed');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flow.stop()).toEqual({ status: 'closed', orderId: 'ord_1' });
  });

  it('polling stops once the order is paid', async () => {
    const { flow, calls, setState } = setup();
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    setState('paid');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flow.view.screen).toBe('success');
    const polls = calls.get;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls.get).toBe(polls);
  });

  it('a refunded order after the link expired has no late_possible', async () => {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const { flow, setState } = setup({ pay: { expiresAt } });
    await vi.advanceTimersByTimeAsync(0);
    flow.pay();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(61_000);
    setState('refunded');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(flow.view.screen).toBe('closed');
    expect(flow.stop()).toEqual({ status: 'closed', orderId: 'ord_1' });
  });
});
