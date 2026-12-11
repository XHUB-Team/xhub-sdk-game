import { describe, expect, it } from 'vitest';
import { isAllowedPaymentUrl } from '../../src/web/urls.js';

describe('isAllowedPaymentUrl', () => {
  it.each([
    'https://pay.x-hub.online/p/pay_1',
    'https://api.x-hub.online/p/pay_1',
    'https://api2.x-hub.online/p/pay_1',
    'https://api3.x-hub.online/p/pay_1',
    'https://app.x-hub.online/sandbox/pay/pay_1',
    'https://qr.nspk.ru/AD10006M8KH2OQ5T8K1Q9ARB4PAQ6R3S?type=02&sum=17000&cur=RUB',
    'https://web.qr.nspk.ru/AD10006M8KH2OQ5T8K1Q9ARB4PAQ6R3S',
  ])('accepts %s', (url) => {
    expect(isAllowedPaymentUrl(url)).toBe(true);
  });

  it.each([
    'http://pay.x-hub.online/p/pay_1',
    'https://evil.example/p/pay_1',
    'https://pay.x-hub.online.evil.example/p',
    'https://x-hub.online.evil.example/p',
    'https://pay.x-hub.online:8443/p/pay_1',
    'https://user:pass@pay.x-hub.online/p/pay_1',
    'javascript:alert(1)',
    'bank100000000111://qr.nspk.ru/AD1',
    '',
    'not a url',
  ])('refuses %s', (url) => {
    expect(isAllowedPaymentUrl(url)).toBe(false);
  });

  it('accepts an extra origin exactly, not its look-alikes', () => {
    const extra = ['https://pay.example.com'];
    expect(isAllowedPaymentUrl('https://pay.example.com/x', extra)).toBe(true);
    expect(isAllowedPaymentUrl('https://pay.example.com.evil.example/x', extra)).toBe(false);
    expect(isAllowedPaymentUrl('http://pay.example.com/x', extra)).toBe(false);
  });
});
