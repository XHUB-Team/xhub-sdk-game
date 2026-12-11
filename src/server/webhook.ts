import { createHmac, timingSafeEqual } from 'node:crypto';
import { XHubWebhookError } from './errors.js';

const MAX_AGE_MS = 5 * 60 * 1000;

export interface VerifyWebhookInput {
  rawBody: string | Uint8Array;
  headers: Record<string, string | string[] | undefined>;
  secret: string;
  now?: Date;
}

export interface VerifiedWebhook {
  webhookId: string;
  event: string;
  paymentId: string | null;
}

function header(headers: VerifyWebhookInput['headers'], name: string): string {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;
    const one = Array.isArray(value) ? value[0] : value;
    if (one) return one;
  }
  throw new XHubWebhookError('MISSING_HEADER', `no ${name} header`);
}

export function verifyWebhook(input: VerifyWebhookInput): VerifiedWebhook {
  const webhookId = header(input.headers, 'x-webhook-id');
  const timestamp = header(input.headers, 'x-webhook-timestamp');
  const signature = header(input.headers, 'x-webhook-signature');

  const sentAt = Date.parse(timestamp);
  if (Number.isNaN(sentAt)) throw new XHubWebhookError('BAD_TIMESTAMP', 'X-Webhook-Timestamp is not a date');
  if (Math.abs((input.now ?? new Date()).getTime() - sentAt) > MAX_AGE_MS) {
    throw new XHubWebhookError('STALE_TIMESTAMP', 'X-Webhook-Timestamp is more than 5 minutes away');
  }

  const raw = Buffer.from(input.rawBody);
  const expected = Buffer.from(
    'sha256=' + createHmac('sha256', input.secret).update(`${timestamp}.`).update(raw).digest('hex'),
  );
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new XHubWebhookError('BAD_SIGNATURE', 'X-Webhook-Signature does not match');
  }

  let body: { event?: unknown; payment_id?: unknown };
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new XHubWebhookError('BAD_BODY', 'webhook body is not JSON');
  }
  if (typeof body?.event !== 'string') throw new XHubWebhookError('BAD_BODY', 'webhook body has no event');
  return {
    webhookId,
    event: body.event,
    paymentId: typeof body.payment_id === 'string' ? body.payment_id : null,
  };
}
