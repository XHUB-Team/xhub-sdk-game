# Changelog

All notable changes to `@xhub/game-sdk`. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions: [SemVer](https://semver.org/).

Все заметные изменения пакета `@xhub/game-sdk` на русском идут вторым разделом ниже.

## [0.1.0] - 2026-12-11

First release.

### Added

- **server** (`@xhub/game-sdk/server`, Node 20+): `createXHubClient` with payment calls (`createPayment`, `getPayment`, `listPayments`, `getPaymentSbpLink`, `listPaymentMethods`), refund calls (`createRefund`, `getRefund`, `listRefunds`, `cancelRefund`) and a sandbox call (`expireSandboxPayment`); the Idempotency-Key is derived from `orderId`, failover to the reserve addresses happens only when there was no answer, `XHubError` has the kinds `input`, `auth`, `rejected`, `unknown`
- **server:** `verifyWebhook` (HMAC-SHA256 signature over the raw body, a 5 minute window, `XHubWebhookError`) and the order verdict: `checkOrderPayment` and `orderVerdict` (`paid`, `pending`, `closed`, `refunded`, `foreign`)
- **web** (`@xhub/game-sdk/web`, under 30 KB gzip, no dependencies): the payment sheet `mountXHubSheet` over a game in a Shadow DOM, themes `light`, `dark`, `auto`, languages `ru` and `en`; the order at the game backend, payment in an X-Hub tab, waiting for the outcome until the link expires, and a late payment after the "not paid" screen
- **web:** `httpGameBackend` over HTTP and `bridgeGameBackend` for a game engine WebView: `open`, `resume`, `close`, `reply` to the sheet and `request`, `open_url`, `paid`, `closed` from it; 401 and 403 show "unavailable"; the payment URL opens only on allowed hosts (`isAllowedPaymentUrl`, `extraOrigins`)
- **web:** the lifetime of the link counts from the moment the order arrives, and the optional order field `serverTime` makes it independent of the device clock
- **examples:** a game backend on `node:http`, a page with three products and a Unity WebGL example over the bridge
- README in English and Russian with the purchase path, the `GameBackend` and bridge contract, errors and integration rules; the `xhub-game-sdk` skill for an AI agent; the examples and the skill ship in the package
- MIT license

## [0.1.0] - 2026-12-11 (на русском)

Первый выпуск.

### Added

- **server** (`@xhub/game-sdk/server`, Node 20+): клиент `createXHubClient` с ручками платежей (`createPayment`, `getPayment`, `listPayments`, `getPaymentSbpLink`, `listPaymentMethods`), возвратов (`createRefund`, `getRefund`, `listRefunds`, `cancelRefund`) и песочницы (`expireSandboxPayment`); ключ идемпотентности из `orderId`, переход на резервные адреса только когда ответа не было, ошибки `XHubError` с видами `input`, `auth`, `rejected`, `unknown`
- **server:** `verifyWebhook` (подпись HMAC-SHA256 по сырому телу, окно в 5 минут, `XHubWebhookError`) и вердикт заказа: `checkOrderPayment` и `orderVerdict` (`paid`, `pending`, `closed`, `refunded`, `foreign`)
- **web** (`@xhub/game-sdk/web`, до 30 КБ gzip, без зависимостей): окно оплаты `mountXHubSheet` поверх игры в Shadow DOM, темы `light`, `dark`, `auto`, языки `ru` и `en`; заказ у бэкенда игры, оплата во вкладке X-Hub, ожидание итога до конца срока ссылки и поздняя оплата после экрана «не оплачено»
- **web:** `httpGameBackend` по HTTP и `bridgeGameBackend` для WebView движка: сообщения `open`, `resume`, `close`, `reply` в движок и `request`, `open_url`, `paid`, `closed` из окна; 401 и 403 дают «недоступно»; адрес оплаты открывается только на разрешённых хостах (`isAllowedPaymentUrl`, `extraOrigins`)
- **web:** срок ссылки считается от получения заказа, необязательное поле заказа `serverTime` делает его независимым от часов устройства
- **examples:** бэкенд игры на `node:http`, страница с тремя товарами и пример Unity WebGL поверх моста
- README на английском и русском с путём покупки, контрактом `GameBackend` и моста, ошибками и правилами интеграции; скилл `xhub-game-sdk` для ИИ-агента; примеры и скилл входят в пакет
- лицензия MIT

[0.1.0]: https://github.com/XHUB-Team/xhub-sdk-game/releases/tag/v0.1.0
