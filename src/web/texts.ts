import type { Locale } from './types.js';

const ru = {
  dialog: 'Оплата',
  close: 'Закрыть',
  methods: 'Способ оплаты',
  sbp: 'СБП',
  card: 'Карта',
  pay: 'Оплатить',
  waiting: 'Подтвердите оплату на странице оплаты',
  reopen: 'Открыть оплату ещё раз',
  backToGame: 'Вернуться в игру',
  blockedTitle: 'Оплата не открылась',
  blockedNote: 'Браузер не дал открыть вкладку',
  openPayment: 'Открыть оплату',
  successNote: 'Оплачено, покупка придёт в игру',
  closedTitle: 'Оплата не прошла',
  closedNote: 'Ссылка на оплату больше не действует. Начните заново',
  tryAgain: 'Попробовать снова',
  timeoutTitle: 'Оплата ещё не подтверждена',
  timeoutNote: 'Если вы оплатили, покупка придёт в игру сама',
  offlineTitle: 'Нет связи',
  offlineNote: 'Проверьте интернет и повторите',
  retry: 'Повторить',
  unavailableTitle: 'Оплата недоступна',
  decimal: ',',
  reasons: {
    UNKNOWN_PRODUCT: 'Этот товар сейчас не продаётся',
    ALREADY_OWNED: 'Этот товар у вас уже есть',
    TOO_MANY_ORDERS: 'Слишком много покупок сразу, попробуйте позже',
    UNAUTHORIZED: 'Войдите в игру заново и повторите',
    PAYMENT_CREATE_FAILED: 'Оплата сейчас не работает, попробуйте позже',
    BAD_PAYMENT_URL: 'Оплата сейчас не работает, попробуйте позже',
  } as Record<string, string>,
  reasonFallback: 'Попробуйте через несколько минут',
};

export type Texts = typeof ru;

const en: Texts = {
  dialog: 'Payment',
  close: 'Close',
  methods: 'Payment method',
  sbp: 'SBP',
  card: 'Card',
  pay: 'Pay',
  waiting: 'Confirm the payment on the payment page',
  reopen: 'Open payment again',
  backToGame: 'Back to the game',
  blockedTitle: 'Payment did not open',
  blockedNote: 'The browser blocked the new tab',
  openPayment: 'Open payment',
  successNote: 'Paid, your purchase is on its way to the game',
  closedTitle: 'Payment did not go through',
  closedNote: 'The payment link is no longer valid. Start again',
  tryAgain: 'Try again',
  timeoutTitle: 'Payment not confirmed yet',
  timeoutNote: 'If you paid, the purchase will reach the game by itself',
  offlineTitle: 'No connection',
  offlineNote: 'Check the internet and retry',
  retry: 'Retry',
  unavailableTitle: 'Payment unavailable',
  decimal: '.',
  reasons: {
    UNKNOWN_PRODUCT: 'This item is not on sale right now',
    ALREADY_OWNED: 'You already own this item',
    TOO_MANY_ORDERS: 'Too many purchases at once, try later',
    UNAUTHORIZED: 'Sign in to the game again and retry',
    PAYMENT_CREATE_FAILED: 'Payment is not working right now, try later',
    BAD_PAYMENT_URL: 'Payment is not working right now, try later',
  },
  reasonFallback: 'Try again in a few minutes',
};

export const TEXTS: Record<Locale, Texts> = { ru, en };

export function formatRub(amount: string, t: Texts): string {
  const [whole = '0', kop = '00'] = amount.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${grouped}${kop === '00' ? '' : t.decimal + kop}\u00a0₽`;
}
