import { clearBridgeHandlers, hasBridge, post, setBridgeHandlers, type BridgeHandlers } from './bridge.js';
import { startFlow, type Flow, type PayTab } from './flow.js';
import { createFrame } from './sheet.js';
import { TEXTS } from './texts.js';
import type { BuyResult, GameBackend, Locale, ProductDisplay, Theme } from './types.js';
import { isAllowedPaymentUrl } from './urls.js';
import { renderScreen, updatePick, type Actions } from './views.js';

export interface MountOptions {
  backend: GameBackend;
  locale?: Locale;
  theme?: Theme;
  container?: HTMLElement;
  extraOrigins?: string[];
}

export interface XHubSheet {
  buy(productId: string, display: ProductDisplay): Promise<BuyResult>;
  close(): void;
  destroy(): void;
}

export function mountXHubSheet(opts: MountOptions): XHubSheet {
  const t = TEXTS[opts.locale ?? 'ru'];
  const theme = opts.theme ?? 'light';
  const bridge = hasBridge();
  let flow: Flow | null = null;
  let product: ProductDisplay | null = null;
  let shown: HTMLElement | null = null;
  let finish: ((result: BuyResult) => void) | null = null;
  let destroyed = false;

  const frame = createFrame({ gameElement: opts.container, onClosed: end });
  frame.setLabel(t.dialog);

  const actions: Actions = {
    close: () => frame.close(),
    setMethod: (m) => flow?.setMethod(m),
    pay: () => flow?.pay(),
    reopen: () => flow?.reopen(),
    retry: () => flow?.retry(),
  };

  function end(): void {
    const result = flow?.stop();
    flow = null;
    shown = null;
    if (result) finish?.(result);
    finish = null;
  }

  function render(): void {
    if (!flow || !product) return;
    const view = flow.view;
    if (shown && (view.screen === 'pick' || view.screen === 'opening') && updatePick(shown, view, t)) return;
    shown = renderScreen(view, product, t, actions);
    frame.show(shown);
  }

  function openTab(): PayTab | null {
    if (bridge) return { go: (url) => post({ v: 1, type: 'open_url', url }), close: () => {} };
    const tab = window.open('', '_blank');
    if (!tab) return null;
    tab.opener = null;
    return { go: (url) => tab.location.replace(url), close: () => tab.close() };
  }

  function openUrl(url: string): void {
    if (bridge) post({ v: 1, type: 'open_url', url });
    else window.open(url, '_blank', 'noopener');
  }

  function onVisibility(): void {
    if (document.visibilityState === 'visible') flow?.resume();
  }
  document.addEventListener('visibilitychange', onVisibility);

  function buy(productId: string, display: ProductDisplay): Promise<BuyResult> {
    if (destroyed) return Promise.resolve({ status: 'failed', reason: 'DESTROYED' });
    if (flow) return Promise.resolve({ status: 'busy' });
    frame.setTheme(theme);
    product = display;
    flow = startFlow({
      backend: opts.backend,
      productId,
      isAllowedUrl: (url) => isAllowedPaymentUrl(url, opts.extraOrigins),
      openTab,
      openUrl,
      onPaid: (orderId) => bridge && post({ v: 1, type: 'paid', orderId }),
      render,
      now: () => Date.now(),
      isVisible: () => document.visibilityState === 'visible',
    });
    render();
    frame.open();
    return new Promise((resolve) => (finish = resolve));
  }

  const handlers: BridgeHandlers = {
    open: (productId, display) => flow || void buy(productId, display).then((result) => post({ v: 1, type: 'closed', result })),
    resume: () => flow?.resume(),
    close: () => frame.close(),
  };
  if (bridge) setBridgeHandlers(handlers);

  return {
    buy,
    close: () => frame.close(),
    destroy() {
      destroyed = true;
      end();
      document.removeEventListener('visibilitychange', onVisibility);
      if (bridge) clearBridgeHandlers(handlers);
      frame.destroy();
    },
  };
}
