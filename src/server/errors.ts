export type XHubErrorKind = 'input' | 'auth' | 'rejected' | 'unknown';

export class XHubError extends Error {
  readonly kind: XHubErrorKind;
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: unknown;
  readonly retryAfter?: number;

  constructor(init: {
    kind: XHubErrorKind;
    status: number;
    code: string;
    message: string;
    details?: unknown;
    retryAfter?: number;
  }) {
    super(init.message);
    this.name = 'XHubError';
    this.kind = init.kind;
    this.status = init.status;
    this.code = init.code;
    this.retryable = init.kind === 'unknown';
    if (init.details !== undefined) this.details = init.details;
    if (init.retryAfter !== undefined) this.retryAfter = init.retryAfter;
  }
}

export function inputError(message: string): XHubError {
  return new XHubError({ kind: 'input', status: 0, code: 'INPUT', message });
}

export function errorKind(status: number, code: string): XHubErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'unknown';
  if (status === 502 && code === 'PROVIDER_ERROR') return 'rejected';
  if (status >= 500) return 'unknown';
  return 'rejected';
}

export type WebhookErrorCode =
  | 'MISSING_HEADER'
  | 'BAD_TIMESTAMP'
  | 'STALE_TIMESTAMP'
  | 'BAD_SIGNATURE'
  | 'BAD_BODY';

export class XHubWebhookError extends Error {
  readonly code: WebhookErrorCode;

  constructor(code: WebhookErrorCode, message: string) {
    super(message);
    this.name = 'XHubWebhookError';
    this.code = code;
  }
}
