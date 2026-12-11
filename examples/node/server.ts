import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  XHubError,
  XHubWebhookError,
  checkOrderPayment,
  createXHubClient,
  verifyWebhook,
  type PaymentMethod,
  type XHubClient,
} from '@xhub/game-sdk/server';

const CATALOG: Record<string, { title: string; amountRub: string; gems: number }> = {
  gems_100: { title: '100 gems', amountRub: '10.00', gems: 100 },
  gems_550: { title: '550 gems', amountRub: '50.00', gems: 550 },
  gems_1200: { title: '1200 gems', amountRub: '100.00', gems: 1200 },
};

interface Player { id: string; createdAt: string; phone: string; email: string; gems: number }
interface Order {
  orderId: string; playerId: string; productId: string; amountRub: string;
  state: 'new' | 'payment_pending' | 'delivered' | 'closed' | 'refunded';
  method?: PaymentMethod; paymentId?: string; paymentUrl?: string; expiresAt?: string; deliveredAt?: string;
  expiredAt?: string;
}
interface Data { players: Record<string, Player>; tokens: Record<string, string>; orders: Record<string, Order> }

export interface AppDeps {
  client: Pick<XHubClient, 'createPayment' | 'getPayment'>;
  webhookSecret: string;
  publicUrl: string;
  dataFile: string;
  staticFiles?: Record<string, [string, URL]>;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) { super(code); this.status = status; }
}

const LATE_PAYMENT_WINDOW_MS = 24 * 3_600_000;
const BODY_LIMIT = 16_384;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const STATIC: Record<string, [string, URL]> = {
  '/': ['text/html', new URL('../web/index.html', import.meta.url)],
  '/sdk/web.js': ['text/javascript', new URL('../../dist/web/index.js', import.meta.url)],
};

export function createApp(deps: AppDeps) {
  const data: Data = existsSync(deps.dataFile)
    ? JSON.parse(readFileSync(deps.dataFile, 'utf8'))
    : { players: {}, tokens: {}, orders: {} };
  const staticFiles = deps.staticFiles ?? STATIC;
  const payLocks = new Map<string, Promise<unknown>>();
  const save = () => (writeFileSync(`${deps.dataFile}.tmp`, JSON.stringify(data)), renameSync(`${deps.dataFile}.tmp`, deps.dataFile));

  function playerOf(req: IncomingMessage): Player {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const player = token ? data.players[data.tokens[sha256(token)] ?? ''] : undefined;
    if (!player) throw new HttpError(401, 'UNAUTHORIZED');
    return player;
  }

  function orderOf(orderId: string, player: Player): Order {
    const order = data.orders[orderId];
    if (!order || order.playerId !== player.id) throw new HttpError(404, 'ORDER_NOT_FOUND');
    return order;
  }

  const view = (o: Order) => ({
    orderId: o.orderId, productId: o.productId, amountRub: o.amountRub, state: o.state,
    paymentUrl: o.paymentUrl, expiresAt: o.expiresAt,
    serverTime: new Date().toISOString(),
  });

  async function sync(order: Order): Promise<void> {
    if (!order.paymentId) return;
    const { verdict, payment } = await checkOrderPayment(deps.client, {
      paymentId: order.paymentId, orderId: order.orderId, amountRub: order.amountRub,
    });
    if (verdict === 'paid' && !order.deliveredAt && order.state !== 'refunded') {
      const product = Object.hasOwn(CATALOG, order.productId) ? CATALOG[order.productId] : undefined;
      if (!product) throw new Error(`order ${order.orderId}: product ${order.productId} is not in the catalog`);
      data.players[order.playerId]!.gems += product.gems;
      order.deliveredAt = new Date().toISOString();
      order.state = 'delivered';
    } else if (verdict === 'closed' && order.state === 'payment_pending') {
      order.state = 'closed';
      if (payment.status === 'expired') order.expiredAt = new Date().toISOString();
    } else if (verdict === 'refunded' && order.state !== 'refunded') {
      order.state = 'refunded';
    } else if (verdict === 'foreign') {
      console.warn(`payment ${order.paymentId} does not match order ${order.orderId}`);
    }
    save();
  }

  async function syncOpen(order: Order): Promise<void> {
    const lateUntil = order.expiredAt ? Date.parse(order.expiredAt) + LATE_PAYMENT_WINDOW_MS : 0;
    if (order.state !== 'payment_pending' && !(order.state === 'closed' && Date.now() < lateUntil)) return;
    await sync(order).catch(() => {});
  }

  function register(body: Record<string, unknown>) {
    const { phone, email } = body;
    if (typeof phone !== 'string' || !/^\+\d{10,15}$/.test(phone)) throw new HttpError(400, 'BAD_PHONE');
    if (typeof email !== 'string' || !email.includes('@')) throw new HttpError(400, 'BAD_EMAIL');
    const token = randomBytes(32).toString('base64url');
    const player: Player = { id: randomUUID(), createdAt: new Date().toISOString(), phone, email, gems: 0 };
    data.players[player.id] = player;
    data.tokens[sha256(token)] = player.id;
    save();
    return { token };
  }

  function createOrder(player: Player, body: Record<string, unknown>) {
    const productId = String(body.productId);
    const product = Object.hasOwn(CATALOG, productId) ? CATALOG[productId] : undefined;
    if (!product) throw new HttpError(400, 'UNKNOWN_PRODUCT');
    const order: Order = { orderId: randomUUID(), playerId: player.id, productId, amountRub: product.amountRub, state: 'new' };
    data.orders[order.orderId] = order;
    save();
    return view(order);
  }

  async function serialized<T>(orderId: string, work: () => Promise<T>): Promise<T> {
    const result = (payLocks.get(orderId) ?? Promise.resolve()).then(work);
    const tail = result.catch(() => {});
    payLocks.set(orderId, tail);
    try {
      return await result;
    } finally {
      if (payLocks.get(orderId) === tail) payLocks.delete(orderId);
    }
  }

  async function pay(order: Order, player: Player, body: Record<string, unknown>) {
    if (order.state === 'payment_pending') return view(order);
    if (order.state !== 'new') throw new HttpError(409, 'ORDER_CLOSED');
    if (body.method !== 'sbp' && body.method !== 'card') throw new HttpError(400, 'BAD_METHOD');
    order.method ??= body.method;
    save();
    try {
      const payment = await deps.client.createPayment({
        orderId: order.orderId,
        amountRub: order.amountRub,
        method: order.method,
        description: CATALOG[order.productId]!.title,
        customer: { id: player.id, registeredAt: player.createdAt, phone: player.phone, email: player.email },
        successUrl: `${deps.publicUrl}/return`,
        webhookUrl: `${deps.publicUrl}/webhook`,
      });
      Object.assign(order, {
        state: 'payment_pending', paymentId: payment.id, paymentUrl: payment.payment_url, expiresAt: payment.expires_at,
      });
      save();
      return view(order);
    } catch (error) {
      if (error instanceof XHubError && error.kind === 'unknown') throw new HttpError(503, 'PAYMENT_STATUS_UNKNOWN');
      if (order.state === 'new') order.state = 'closed';
      save();
      console.warn(`payment for ${order.orderId} refused: ${error instanceof XHubError ? error.code : error}`);
      throw new HttpError(502, 'PAYMENT_CREATE_FAILED');
    }
  }

  async function webhook(raw: Buffer, req: IncomingMessage): Promise<number> {
    let paymentId: string | null;
    try {
      ({ paymentId } = verifyWebhook({ rawBody: raw, headers: req.headers, secret: deps.webhookSecret }));
    } catch (error) {
      if (error instanceof XHubWebhookError) return 401;
      throw error;
    }
    const order = Object.values(data.orders).find((o) => paymentId && o.paymentId === paymentId);
    if (!order) return 200;
    try {
      await sync(order);
    } catch {
      return 503;
    }
    return 200;
  }

  async function route(req: IncomingMessage, path: string, raw: Buffer): Promise<[number, unknown]> {
    const body = (): Record<string, unknown> => {
      try { return JSON.parse(raw.toString('utf8') || '{}') ?? {}; } catch { throw new HttpError(400, 'BAD_JSON'); }
    };
    const m = /^\/api\/orders\/([0-9a-f-]{36})(\/pay)?$/.exec(path);
    if (req.method === 'POST' && path === '/webhook') return [await webhook(raw, req), {}];
    if (req.method === 'POST' && path === '/api/players') return [201, register(body())];
    if (req.method === 'GET' && path === '/api/me') {
      const player = playerOf(req);
      await Promise.all(Object.values(data.orders).filter((o) => o.playerId === player.id).map(syncOpen));
      return [200, { gems: player.gems }];
    }
    if (req.method === 'POST' && path === '/api/orders') return [201, createOrder(playerOf(req), body())];
    if (req.method === 'POST' && m?.[2]) {
      const player = playerOf(req);
      const order = orderOf(m[1]!, player);
      const input = body();
      return [200, await serialized(order.orderId, () => pay(order, player, input))];
    }
    if (req.method === 'GET' && m && !m[2]) {
      const order = orderOf(m[1]!, playerOf(req));
      await syncOpen(order);
      return [200, view(order)];
    }
    if (req.method === 'GET' && path === '/return') return [200, { message: 'Payment page closed, go back to the game' }];
    return [404, { error: 'NOT_FOUND' }];
  }

  function readBody(req: IncomingMessage): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      if (Number(req.headers['content-length']) > BODY_LIMIT) return reject(new HttpError(413, 'TOO_LARGE'));
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > BODY_LIMIT) {
          req.pause();
          req.removeAllListeners('data');
          return reject(new HttpError(413, 'TOO_LARGE'));
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let status: number;
    let reply: unknown;
    let headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store' };
    try {
      let path: string;
      try {
        path = new URL(req.url ?? '/', 'http://x').pathname;
      } catch {
        throw new HttpError(400, 'BAD_REQUEST');
      }
      const file = staticFiles[path];
      if (req.method === 'GET' && file) {
        try {
          const content = readFileSync(file[1]);
          res.writeHead(200, { 'content-type': file[0] }).end(content);
          return;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'NOT_FOUND');
          throw error;
        }
      }
      [status, reply] = await route(req, path, await readBody(req));
    } catch (error) {
      [status, reply] = error instanceof HttpError ? [error.status, { error: error.message }] : [500, { error: 'INTERNAL' }];
      if (!(error instanceof HttpError)) console.error(error);
      if (status === 413) {
        headers = { ...headers, connection: 'close' };
        res.once('finish', () => req.destroy());
      }
    }
    res.writeHead(status, headers).end(JSON.stringify(reply));
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = (name: string) => process.env[name] || (console.error(`${name} is not set`), process.exit(1));
  const client = createXHubClient({
    apiKey: env('XHUB_API_KEY'),
    apiSecret: env('XHUB_API_SECRET'),
    baseUrls: process.env.XHUB_API_BASE?.split(',').map((base) => `${base.replace(/\/+$/, '')}/api/v1`),
  });
  const handle = createApp({
    client,
    webhookSecret: env('XHUB_WEBHOOK_SECRET'),
    publicUrl: env('PUBLIC_URL').replace(/\/+$/, ''),
    dataFile: process.env.DATA_FILE ?? 'data.json',
  });
  const port = Number(process.env.PORT ?? 8787);
  createServer((req, res) => void handle(req, res)).listen(port, () => console.log(`listening on :${port}`));
}
