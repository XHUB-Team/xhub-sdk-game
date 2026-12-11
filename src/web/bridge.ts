import type { BridgeIn, BridgeOut, ProductDisplay } from './types.js';

export interface BridgeHandlers {
  open(productId: string, display: ProductDisplay): void;
  resume(): void;
  close(): void;
}

const pending = new Map<number, (ok: boolean, body: unknown, status: number | undefined) => void>();
let handlers: BridgeHandlers | null = null;
let nextId = 1;

export function hasBridge(): boolean {
  return typeof window !== 'undefined' && window.XHubHost !== undefined;
}

export function post(msg: BridgeOut): void {
  window.XHubHost?.post(JSON.stringify(msg));
}

function deliver(msg: BridgeIn): void {
  if (msg?.v !== 1) return;
  if (msg.type === 'reply') return pending.get(msg.id)?.(msg.ok, msg.body, msg.status);
  if (msg.type === 'open') return handlers ? handlers.open(msg.productId, msg.display) : refuseOpen();
  if (msg.type === 'resume') return handlers?.resume();
  if (msg.type === 'close') return handlers?.close();
}

function refuseOpen(): void {
  post({ v: 1, type: 'closed', result: { status: 'failed', reason: 'NOT_MOUNTED' } });
}

function listen(): void {
  window.XHubSheet = { deliver };
}

export function bridgeRequest(
  action: 'create' | 'pay' | 'get',
  body: Record<string, string>,
  timeoutMs: number,
): Promise<{ ok: boolean; body: unknown; status?: number } | null> {
  listen();
  const id = nextId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(null);
    }, timeoutMs);
    pending.set(id, (ok, replyBody, status) => {
      pending.delete(id);
      clearTimeout(timer);
      resolve({ ok, body: replyBody, status });
    });
    post({ v: 1, type: 'request', id, action, body });
  });
}

export function setBridgeHandlers(next: BridgeHandlers): void {
  handlers = next;
  listen();
}

export function clearBridgeHandlers(own: BridgeHandlers): void {
  if (handlers === own) handlers = null;
}
