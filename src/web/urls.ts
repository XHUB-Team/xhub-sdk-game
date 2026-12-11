const PAYMENT_HOSTS = [
  'pay.x-hub.online',
  'api.x-hub.online',
  'api2.x-hub.online',
  'api3.x-hub.online',
  'app.x-hub.online',
  'qr.nspk.ru',
  'web.qr.nspk.ru',
];

export function isAllowedPaymentUrl(url: string, extraOrigins: readonly string[] = []): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
  if (!parsed.port && PAYMENT_HOSTS.includes(parsed.hostname)) return true;
  return extraOrigins.some((origin) => {
    try {
      return new URL(origin).origin === parsed.origin;
    } catch {
      return false;
    }
  });
}
