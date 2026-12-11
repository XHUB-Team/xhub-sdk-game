<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
    <img src=".github/assets/logo-light.svg" alt="x-hub game sdk" height="64">
  </picture>
</p>

# @xhub/game-sdk

[English](README.md) | Русский

Платежи X-Hub для игр, на TypeScript. Один пакет, две точки входа:

- `@xhub/game-sdk/server`: ваш бэкенд говорит с API X-Hub: платежи, возвраты, проверка вебхука, вердикт по заказу. Ключи живут только здесь.
- `@xhub/game-sdk/web`: окно оплаты, которое выезжает поверх любой игры и отправляет игрока на страницу оплаты X-Hub.

Что делает SDK: создаёт платёж по заказу, открывает страницу оплаты X-Hub, ждёт исхода, сообщает вашему бэкенду, оплачен ли заказ. Чего не делает: не выдаёт товар, не хранит историю покупок, не знает ваших товаров и игроков. Выдача за вами, и решает о ней только ваш бэкенд.

Правила, которые стоит прочитать до кода: [Правила интеграции](#правила-интеграции). Для ИИ-агента: [skills/xhub-game-sdk/SKILL.md](skills/xhub-game-sdk/SKILL.md) (на английском).

## Установка

Пакета пока нет в npm. Два способа:

- Из git-тега этого репозитория:

  ```bash
  npm i github:XHUB-Team/xhub-sdk-game#v0.1.0
  ```

- Из архива, приложенного к релизу на GitHub (собран через `npm pack`):

  ```bash
  npm i ./xhub-game-sdk-0.1.0.tgz
  ```

В пакет входят `dist`, `examples` и `skills`, поэтому примеры и навык для агента, названные ниже, лежат и в `node_modules/@xhub/game-sdk`.

Серверная точка входа: Node 20+. Веб-точка входа: браузеры последних двух лет, WebView Android и iOS, без зависимостей, меньше 30 КБ в gzip.

## Путь одной покупки

```
tap "Buy" -> sheet.buy -> your backend creates the order (price from your catalog)
          -> tap "Pay" -> your backend calls createPayment -> X-Hub payment page in a new tab
          -> player pays -> X-Hub webhook -> verifyWebhook + checkOrderPayment -> verdict "paid"
          -> your backend delivers the goods once -> the sheet sees the order paid -> game shows them
```

То же словами: игрок жмёт «Купить», `sheet.buy` просит ваш бэкенд создать заказ (цена из вашего каталога); игрок жмёт «Оплатить», бэкенд вызывает `createPayment`, страница оплаты X-Hub открывается в новой вкладке; игрок платит, приходит вебхук X-Hub, бэкенд делает `verifyWebhook` и `checkOrderPayment` и получает вердикт `paid`; бэкенд выдаёт товар один раз, окно видит оплаченный заказ, игра показывает покупку.

### Бэкенд

```ts
import { checkOrderPayment, createXHubClient, verifyWebhook, XHubError, XHubWebhookError } from '@xhub/game-sdk/server';

const xhub = createXHubClient({ apiKey: process.env.XHUB_API_KEY!, apiSecret: process.env.XHUB_API_SECRET! });

const payment = await xhub.createPayment({
  orderId: order.id,
  amountRub: order.amountRub,
  method: 'sbp',
  description: product.title,
  customer: { id: player.id, registeredAt: player.createdAt, phone: player.phone, email: player.email },
  successUrl: 'https://game.example.com/return',
  webhookUrl: 'https://game.example.com/xhub/webhook',
});

try {
  const { paymentId } = verifyWebhook({ rawBody, headers: req.headers, secret: process.env.XHUB_WEBHOOK_SECRET! });
  const order = paymentId ? findOrderByPaymentId(paymentId) : undefined;
  if (!order) return reply(200);
  const { verdict } = await checkOrderPayment(xhub, { paymentId: order.paymentId, orderId: order.id, amountRub: order.amountRub });
  if (verdict === 'paid') deliverOnce(order);
  reply(200);
} catch (error) {
  if (error instanceof XHubWebhookError) reply(401);
  else if (error instanceof XHubError) reply(503);
  else throw error;
}
```

Что делает пример по порядку:

- `createPayment` вызывается в вашем `POST /orders/:id/pay`. Сумма берётся из вашего заказа, никогда из игры. `orderId` уходит как `external_id` и задаёт Idempotency-Key: один и тот же `orderId` даёт один и тот же платёж. Способ вывода ключа зафиксирован на всё время жизни пакета, поэтому повтор после обновления находит тот же платёж. Сохраните `payment.id`, `payment.payment_url` и `payment.expires_at` вместе с заказом.
- Обработчик вебхука проверяет подпись по сырому телу, затем сам читает платёж, а не верит телу.
- На вебхук без `payment_id` (`paymentId` равен `null`, например событие статуса шлюза) или на платёж не вашего заказа отвечайте 200 и ничего больше не делайте.
- Выдаёт товар только вердикт `paid`.
- `XHubWebhookError` значит, что запрос не от X-Hub или слишком старый: 401. `XHubError` значит, что платёж не удалось прочитать: 503, и X-Hub повторит вебхук.

Входные данные `createPayment`: `orderId`, `amountRub` (строка с двумя знаками после точки), `method` (`sbp`, `card` или `sberpay`; само окно предлагает `sbp` и `card`), `description`, `customer` (`id`, `registeredAt` в ISO-8601 со смещением или `YYYY-MM-DD`, `phone` в E.164, например `+79001234567`, `email`), `successUrl`, `webhookUrl`. Необязательные: `metadata` (значения-строки) и `extra`, любое другое поле `POST /payments` (`client_info`, `ttl_minutes`, `shop_id`, ...), отправляется как есть. Пропущенное или неверное поле бросает `XHubError` с `kind: 'input'` до любого запроса. Описание игрок видит в приложении банка.

Вердикты `checkOrderPayment`:

| Вердикт | Статус X-Hub | Что делать |
|---|---|---|
| `paid` | `paid`, `settled`, а `external_id` и сумма платежа совпадают с заказом | выдать товар, один раз на заказ |
| `pending` | `pending`, `processing`, `amount_mismatch`, любой статус, которого пакет не знает (его хранит `rawStatus`) | ждать |
| `closed` | `expired`, `failed`, `cancelled` | показать «не оплачено»; `expired` ещё может стать `paid` |
| `refunded` | `refunded` | деньги вернулись; заберите товар, если игра это умеет |
| `foreign` | платёж относится к другому заказу или другой сумме | ничего не выдавать, записать в журнал |

Параметры клиента: `apiKey`, `apiSecret`, `baseUrls` (по умолчанию `DEFAULT_BASE_URLS`: сначала основной адрес, затем два резервных) и `timeoutMs` (на одну попытку, по умолчанию 15 000). Ответы сохраняют имена полей API (`amount_rub`, `external_id`); неизвестные поля сохраняются, не отбрасываются. У `Payment` поле `status` сужено до `PAYMENT_STATUSES` или `'unknown'`; для неизвестного статуса исходная строка остаётся в `rawStatus`.

| Метод | Запрос | Примечания |
|---|---|---|
| `createPayment(input)` | `POST /payments` | один и тот же `orderId` возвращает один и тот же платёж |
| `getPayment(id)` | `GET /payments/:id` | |
| `listPayments(query)` | `GET /payments` | `page`, `perPage`, `status`, `from`, `to`, `shopId`; фильтра по `external_id` нет, храните id платежа вместе с заказом |
| `getPaymentSbpLink(id)` | `GET /payments/:id/sbp-link` | строка или `null`; по умолчанию выключено для каждого аккаунта, иначе `403 SBP_LINK_NOT_SUPPORTED` |
| `listPaymentMethods()` | `GET /payment-methods` | только при включённом выборе терминала, иначе `403 METHOD_SELECTION_DISABLED` |
| `createRefund(input)` | `POST /refunds` | `refundId` (уходит как `external_id`, задаёт Idempotency-Key), `paymentId`, `reason` (до 500 символов, игроку не показывается), необязательный `amountRub` для частичного возврата, иначе возвращается весь остаток; один и тот же `refundId` возвращает ту же заявку на возврат |
| `getRefund(id)` | `GET /refunds/:id` | единственное место с `remaining_rub` |
| `listRefunds(query)` | `GET /refunds` | `page`, `perPage`, `status`, `paymentId`, `externalId` |
| `cancelRefund(id)` | `POST /refunds/:id/cancel` | пока заявка не взята в работу, иначе `409 CANNOT_CANCEL` |
| `expireSandboxPayment(id)` | `POST /sandbox/payments/:id/expire` | только песочница: переводит ожидающий платёж в `expired` |

`verifyWebhook({ rawBody, headers, secret, now? })` проверяет `X-Webhook-Signature = sha256=hex(HMAC-SHA256(secret, timestamp + "." + rawBody))` и что метка времени отстоит от текущего момента не более чем на 5 минут в любую сторону; имена заголовков сравниваются без учёта регистра. Возвращает `{ webhookId, event, paymentId }`. `webhookId` одинаков при каждой повторной доставке одного события: по нему отбрасывайте повторы. `paymentId` равен `null` у событий без платежа. Тело события не статус платежа: прочитайте платёж, прежде чем что-то выдавать.

`checkOrderPayment(client, { paymentId, orderId, amountRub })` читает платёж и возвращает `{ verdict, payment }`; если платёж не удалось прочитать, бросает `XHubError`, и вебхук получает 503. `orderVerdict(payment, { orderId, amountRub })` принимает то же решение чистой функцией над платежом, который у вас уже есть.

### Игра

```ts
import { httpGameBackend, mountXHubSheet } from '@xhub/game-sdk/web';

const sheet = mountXHubSheet({
  backend: httpGameBackend({ baseUrl: 'https://game.example.com/api', getToken: () => session.token }),
  locale: 'ru',
  theme: 'light',
  container: document.getElementById('game')!,
});

const result = await sheet.buy('gems_100', { title: '100 gems', description: 'A small pouch' });
await refreshInventoryFromYourBackend();
```

Параметры `mountXHubSheet`: `backend` (обязателен), `locale` (`'ru'` по умолчанию или `'en'`), `theme` (`'light'` по умолчанию, `'dark'`, `'auto'`), `container` и `extraOrigins`. `container` это элемент игры (canvas или его обёртка): окно берёт его ширину и делает его `inert`, пока окно показано; без `container` окно берёт ширину страницы. `result.status` бывает `'paid'`, `'closed'`, `'cancelled'`, `'failed'` или `'busy'`. Всегда обновляйте инвентарь с вашего бэкенда после покупки: результат окна не последнее слово о заказе.

Окно живёт в собственном Shadow DOM, поэтому стили игры до него не доходят, а его стили не протекают на страницу. Оно использует системные шрифты и не имеет зависимостей. Закрыть его можно клавишей Esc, касанием затемнённой области и свайпом вниз по окну. После оплаченного заказа окно закрывается само через 5 с; касание или нажатие клавиши останавливает отсчёт.

Окно показывает цену из вашего заказа, не из игры. «Оплатить» открывает страницу оплаты X-Hub в новой вкладке прямо в обработчике касания; на компьютере страница показывает QR-код, на телефоне список банков. Если браузер заблокировал вкладку, окно показывает «Открыть оплату». Адрес оплаты открывается только на `https`-хостах X-Hub и НСПК (`isAllowedPaymentUrl`); свои добавляются через `extraOrigins`. Встроенные хосты: `pay.x-hub.online`, `api.x-hub.online`, `api2.x-hub.online`, `api3.x-hub.online`, `app.x-hub.online`, `qr.nspk.ru` и `web.qr.nspk.ru`; адрес должен быть `https`, без порта, логина и пароля. `extraOrigins` это полные origin, например `https://pay.example.com`. Окно проверяет адрес перед открытием и перед отправкой `open_url` в движок, поэтому движок получает уже проверенный адрес.

`BuyResult`: `status` говорит, как закончилось окно, `orderId` задан, если заказ существовал. `paid`: ваш бэкенд увидел заказ оплаченным. `closed`: не оплачено (`late_possible: true`, когда платёж ещё может прийти). `cancelled`: игрок закрыл окно, пока исход был неизвестен. `failed`: окно не смогло продолжить, `reason` называет причину: код `BackendError` (`UNAUTHORIZED`, `PAYMENT_CREATE_FAILED`, `NETWORK`, ...), `BAD_PAYMENT_URL` (ссылка оплаты не на разрешённом хосте), `NOT_MOUNTED` (см. мост) или `DESTROYED` (`buy` после `destroy`). `busy`: окно уже открыто. `sheet.close()` закрывает открытое окно, как касание игрока; `sheet.destroy()` убирает окно и его слушатели, и каждый следующий `buy` отвечает `failed` с `DESTROYED`.

Окно опрашивает ваш бэкенд каждые 2 с первые 2 минуты, затем каждые 5 с, и сразу, когда вкладка игры снова видна. Перед тем как сдаться, оно ещё раз спрашивает заказ, поэтому платёж, сделанный пока игра была в фоне, всё равно засчитывается. Если заказ пришёл `closed`, окно показывает «не оплачено», но продолжает опрос до крайнего срока, и платёж, пришедший за это время, переключает экран на «оплачено». Оно останавливается через 60 с после `expiresAt` (через 16 минут, если `expiresAt` нет) с результатом `{ status: 'closed', late_possible: true }`; заказ `closed`, увиденный после `expiresAt`, тоже несёт `late_possible`. Платёж всё же может прийти и позже: проверьте открытые заказы игрока на вашем бэкенде при следующем запуске игры или заходе в магазин.

## Ваш бэкенд для окна

`httpGameBackend` говорит по этому протоколу; реализуйте его на своём бэкенде или передайте свой объект как `backend`:

```ts
import { BackendError, type GameBackend } from '@xhub/game-sdk/web';

const backend: GameBackend = {
  async createOrder(productId) { throw new BackendError('UNKNOWN_PRODUCT'); },
  async pay(orderId, method) { throw new BackendError('ORDER_CLOSED'); },
  async getOrder(orderId) { throw new BackendError('NETWORK'); },
};
```

`method` это `sbp` или `card`. Каждый метод возвращает заказ, описанный ниже, или бросает исключение. Окно различает сбои только по `BackendError.code` (коды в таблице ниже). Любое другое исключение считается `NETWORK`: «нет связи» и «Повторить».

| Запрос | Ответ |
|---|---|
| `POST {baseUrl}/orders` `{ "productId": "gems_100" }` | заказ |
| `POST {baseUrl}/orders/:orderId/pay` `{ "method": "sbp" }` | заказ с `paymentUrl` и `expiresAt` |
| `GET {baseUrl}/orders/:orderId` | заказ |

Каждый запрос несёт `Authorization: Bearer <token>` из `getToken`. `method` это `sbp` или `card`. На каждый вызов отводится 20 с в сумме, включая обновление токена; после этого окно считает вызов отсутствием связи.

Заказ выглядит так:

```json
{ "orderId": "...", "productId": "gems_100", "amountRub": "10.00", "state": "payment_pending",
  "paymentUrl": "https://...", "expiresAt": "2026-12-09T12:15:00Z", "serverTime": "2026-12-09T12:00:00Z" }
```

`serverTime` необязателен: время ваших часов в момент ответа. С ним окно считает срок жизни ссылки по вашим часам, а не по часам устройства игрока, которые могут уходить на часы. Без него окно берёт часы устройства на момент получения заказа, а ссылка, которая выглядит истёкшей в момент создания, считается признаком неверных часов устройства (тогда окно ждёт те же 16 минут, что и без `expiresAt`). Присылайте его.

`state` это одно из `new`, `payment_pending`, `paid`, `delivered`, `closed`, `refunded`. Окно заканчивается «оплачено» на `paid` или `delivered` и «не оплачено» на `closed` или `refunded`.

Окно только читает ваш заказ, поэтому `GET /orders/:orderId` должен держать его актуальным: для заказа в `payment_pending` и для истёкшего прочитайте платёж у X-Hub через `checkOrderPayment` до ответа, выдайте товар на `paid` и переведите `state` по вердикту. Вебхук может опоздать или не прийти вовсе, а окно спрашивает каждые 2 с на каждое открытое окно, поэтому чтение должно быть дешёвым. Пример делает именно так (`sync` в [examples/node](examples/node/server.ts)).

| Вердикт | `state` заказа |
|---|---|
| `paid` | `delivered` (или `paid`, если выдаёте позже) |
| `pending` | без изменений, `payment_pending` |
| `closed` | `closed` |
| `refunded` | `refunded` |
| `foreign` | без изменений; запишите в журнал |

Отказ это любой не-2xx ответ с `{ "error": "<CODE>", "message": "..." }`:

| Код | Когда | Что показывает окно |
|---|---|---|
| `UNKNOWN_PRODUCT` | такого товара нет | недоступно |
| `ALREADY_OWNED` | разовый товар, который у игрока уже есть | недоступно |
| `TOO_MANY_ORDERS` | сработал ваш лимит частоты | недоступно |
| `ORDER_CLOSED` | заказ больше нельзя оплатить | не оплачено |
| `PAYMENT_CREATE_FAILED` | X-Hub отказал в платеже | недоступно |
| `PAYMENT_STATUS_UNKNOWN` | X-Hub не ответил: платёж может существовать | нет связи, «Повторить» повторяет `pay` |
| `UNAUTHORIZED` (или любой 401, 403) | плохая сессия | недоступно (через мост движка 401 или 403 должен дойти до окна, см. мост) |
| любой другой код, 5xx, нет ответа | | нет связи, «Повторить» |

## Игровые движки: мост WebView

В WebView движка токен игрока остаётся в движке. Задайте `window.XHubHost = { post(json) { ... } }` до `mountXHubSheet` и передайте `backend: bridgeGameBackend()`. Сообщения несут `v: 1`.

Порядок: `window.XHubSheet` появляется только после того, как `mountXHubSheet` отработал при уже заданном `window.XHubHost`. До этого `window.XHubSheet.deliver` бросает исключение (`window.XHubSheet` равен `undefined`), поэтому движок ничего не шлёт (`open`, `resume`, `close`, `reply`), пока страница не смонтировала окно; проверяйте `window.XHubSheet?.deliver` или пусть страница сообщит движку о готовности. После `sheet.destroy()` страница всё равно отвечает на `open` сообщением `closed` и `{ status: 'failed', reason: 'NOT_MOUNTED' }`. `deliver` принимает объект, `post` получает строку (`JSON.stringify` сообщения); строка, переданная в `deliver`, игнорируется. Второй `open`, пока окно показано, игнорируется, `closed` на него не приходит.

Движок в окно, `window.XHubSheet.deliver(msg)`:

| Сообщение | Смысл |
|---|---|
| `{ v: 1, type: 'open', productId, display: { title, description } }` | открыть окно |
| `{ v: 1, type: 'reply', id, ok, status, body }` | ответ на `request`, в течение 20 с от него (более поздние ответы отбрасываются, окно к тому времени уже показывает «нет связи»; держите собственный HTTP-таймаут движка ниже этого значения). `body` это заказ, или `{ error, message }`, когда `ok` равно false, или `null`, если ответа не было. `status` это HTTP-статус вашего бэкенда: присылайте его, тогда 401 или 403 означает плохую сессию независимо от тела. Без `status` так читается только `{ "error": "UNAUTHORIZED" }`. `ok: true` с телом, которое не заказ, считается отсутствием связи |
| `{ v: 1, type: 'resume' }` | игра снова на переднем плане: опросить сейчас |
| `{ v: 1, type: 'close' }` | закрыть окно |

Окно в движок, `window.XHubHost.post(JSON.stringify(msg))`:

| Сообщение | Смысл |
|---|---|
| `{ v: 1, type: 'request', id, action: 'create' \| 'pay' \| 'get', body }` | вызвать ваш бэкенд (`body`: `productId`, либо `orderId` и `method`) и ответить `reply` с тем же `id` |
| `{ v: 1, type: 'open_url', url }` | открыть страницу оплаты в системном браузере. Окно уже проверило хост (встроенный список и ваши `extraOrigins`), поэтому проверка здесь не нужна; вторая проверка должна использовать тот же список, иначе она заблокирует ваши `extraOrigins` |
| `{ v: 1, type: 'paid', orderId }` | ваш бэкенд увидел заказ оплаченным |
| `{ v: 1, type: 'closed', result }` | окно закрылось с этим `BuyResult`; также ответ на `open` после `destroy()`: `{ status: 'failed', reason: 'NOT_MOUNTED' }` |

Набросок для Unity WebGL: [examples/unity](examples/unity/README.ru.md).

## Ошибки серверной точки входа

Каждый вызов бросает `XHubError` с полями `kind`, `status`, `code`, `message`, `retryable` (true только для `unknown`), а также `details` и `retryAfter` (секунды из `Retry-After`), если X-Hub их прислал. `status` это HTTP-статус, 0, если X-Hub не ответил или пакет отклонил вызов. `code` это `error.code` X-Hub, `HTTP_<status>`, если в ответе его нет, либо код пакета: `INPUT`, `NETWORK`, `TIMEOUT`, `BAD_RESPONSE` (ответ не тот JSON, которого ждали).

| `kind` | Когда | Что делать |
|---|---|---|
| `input` | пакет отклонил вызов до сети: нет поля, сумма не строка вида `"170.00"` | исправить вызов |
| `auth` | 401, 403: ключи, режим (`MODE_MISMATCH`), возможность выключена для вашего аккаунта | исправить ключи или настройку аккаунта |
| `rejected` | 400, 404, 409, 422, `502 PROVIDER_ERROR` | не повторять как есть; для платежа новая попытка требует нового `orderId` |
| `unknown` | 429, прочие 5xx, таймаут, нет сети | платёж может существовать: повторите `createPayment` с тем же `orderId` и телом, он вернёт тот же платёж. На 429 подождите `retryAfter` |

`409` на платежах и возвратах значит «не повтор, а ошибка», а `502 PROVIDER_ERROR` при создании платежа повторяется для того же ключа бесконечно, поэтому оба считаются `rejected`, а не `unknown`.

Клиент шлёт на `api.x-hub.online` и переходит на `api2`, затем на `api3`, с тем же запросом и тем же Idempotency-Key, только когда X-Hub не ответил совсем (сеть, таймаут). HTTP-ответ, даже 5xx, для этого запроса окончателен ([failover](https://docs.x-hub.online/start/failover/)). `baseUrls` заменяет список.

`verifyWebhook` бросает `XHubWebhookError` (вебхук не от X-Hub или не свежий) с `code`: `MISSING_HEADER`, `BAD_TIMESTAMP`, `STALE_TIMESTAMP` (дальше 5 минут), `BAD_SIGNATURE`, `BAD_BODY`. На все отвечайте 401.

## Правила интеграции

Каждое правило закрывает способ потерять деньги или товар. Код ко всем правилам лежит в [examples/node](examples/node/server.ts).

### Цена живёт на сервере

Игра присылает id товара, никогда сумму. Ваш бэкенд берёт сумму из своего каталога и хранит её вместе с заказом; `createPayment` получает её из заказа. Окно показывает сумму из заказа, который вернул ваш бэкенд. Цена, присланная игрой, игнорируется, даже если её шлёт изменённый клиент.

### Ключи живут на бэкенде

`apiKey`, `apiSecret` и секрет вебхука лежат только в окружении вашего бэкенда: никогда в игре, странице WebView, мобильной сборке или git. Веб-точка входа пакета не импортирует серверную, а CI проверяет, что в браузерной сборке нет `X-Api-Secret`.

### Товар только по вердикту `paid`, один раз на заказ

- Выдавайте товар, только когда `checkOrderPayment` вернул `paid`: он читает платёж у X-Hub и сверяет статус, `external_id` и сумму с вашим заказом.
- Не по телу вебхука, не по возвращению игрока через `successUrl`, не по `BuyResult` окна. Это подсказки к проверке, не доказательство.
- Фиксируйте выдачу в заказе (`deliveredAt`) в той же записи, что и товар. Второй вебхук, повтор того же вебхука или параллельная проверка заказа тогда найдут заказ выданным и ничего не сделают.
- `foreign` значит, что платёж не по этому заказу: ничего не выдавайте и разберитесь.

### Вебхук: 200 после записи, 503, когда платёж не прочитать

- Проверяйте подпись по сырому телу до разбора JSON (`verifyWebhook`); на `XHubWebhookError` отвечайте 401 и ничего не делайте.
- Отвечайте 200 после того, как заказ и выдача сохранены, не раньше.
- Если платёж не удалось прочитать (`XHubError`, X-Hub недоступен), отвечайте 503. X-Hub повторяет вебхук: на 5xx, 429, таймаут и сетевые ошибки делает 10 быстрых попыток примерно за 8,5 минуты, затем медленную лесенку до примерно 41 часа. 4xx для большинства событий останавливает повторы, поэтому никогда не отвечайте 4xx на временную неполадку. Подробнее: [доставка вебхуков](https://docs.x-hub.online/webhooks/delivery/).
- Вебхук может прийти поздно, дважды или не прийти вовсе. Проверка заказа (ниже) от него не зависит.

### На `unknown` повторяйте `createPayment` с тем же заказом

Таймаут, сетевая ошибка, 429 или 5xx на `createPayment` значит, что платёж, возможно, уже существует. Оставьте заказ как есть и вызовите `createPayment` снова с тем же `orderId` и тем же телом, включая тот же `method`: Idempotency-Key выводится из `orderId`, поэтому X-Hub вернёт созданный платёж вместо второго. Новый `orderId` это новый платёж. Ответьте окну `PAYMENT_STATUS_UNKNOWN`: оно покажет «Повторить» и повторит `pay`.

На `rejected` (400, 404, 409, 422, `502 PROVIDER_ERROR`) тот же запрос провалится так же: закройте заказ, новая попытка требует нового заказа.

### Поздние платежи и проверка при запуске игры

- Окно перестаёт ждать через 60 с после истечения ссылки и возвращает `closed` с `late_possible`. Банк может подтвердить позже: платёж `expired` в X-Hub может стать `paid`.
- Поэтому игра при каждом запуске и каждом заходе в магазин спрашивает у вашего бэкенда открытые заказы игрока, а ваш бэкенд читает платёж каждого ожидающего или истёкшего заказа (`checkOrderPayment`) и выдаёт товар на `paid`.
- После `closed`, `cancelled`, `failed` или потери связи игра показывает то, что говорит бэкенд, а не то, что сказало окно.

### Настоящие телефон и почта игрока

`customer.phone` и `customer.email` обязательны для пакета. Присылайте настоящие, если они у вас есть, один и тот же `customer.id` для одного игрока и настоящую дату регистрации аккаунта (`registeredAt`), а не время платежа. Пустую строку X-Hub отклоняет; если у игрока действительно нет телефона или почты, X-Hub принимает заглушку правильного формата. Подробнее: [данные клиента](https://docs.x-hub.online/payments/client-data/).

### Мелкие правила

- Сохраняйте `payment.id`, `payment_url` и `expires_at` вместе с заказом сразу после возврата `createPayment`.
- Держите один платёж на заказ. Окно снова шлёт `pay` после «Повторить»: если у заказа уже есть платёж, отвечайте сохранённым.
- Игрок видит и оплачивает только свои заказы: на чужой id заказа отвечайте так же, как на несуществующий (404).
- Сначала проверьте каждый путь в песочнице: ключи `xh_test_`, кнопки на странице оплаты песочницы, `expireSandboxPayment`. См. [песочницу](https://docs.x-hub.online/start/sandbox/).

## Песочница

Ключи песочницы начинаются с `xh_test_` и используют тот же адрес. На странице оплаты песочного платежа есть кнопки «оплачено», «ошибка» и «истёк»; `expireSandboxPayment` истекает платёж из кода. Вебхуки приходят и подписываются так же, как в проде. Подробнее: [песочница X-Hub](https://docs.x-hub.online/start/sandbox/).

## Примеры

- [examples/node](examples/node/server.ts): бэкенд на `node:http` с данными в JSON-файле: игроки, заказы, платёж, вебхук, выдача один раз. Он же отдаёт `examples/web`. Запуск из корня репозитория после `npm ci`, на Node 22.18 или новее (он запускает TypeScript-файл напрямую):

  ```bash
  XHUB_API_KEY=xh_test_... XHUB_API_SECRET=... XHUB_WEBHOOK_SECRET=... \
  PUBLIC_URL=https://your-public-address node examples/node/server.ts
  ```

  Переменные: `XHUB_API_KEY`, `XHUB_API_SECRET` и `XHUB_WEBHOOK_SECRET` из кабинета X-Hub (обязательны); `PUBLIC_URL`, https-адрес, на который X-Hub шлёт вебхуки (`${PUBLIC_URL}/webhook`; обязателен); `XHUB_API_BASE`, хосты API через запятую без суффикса `/api/v1` (необязательно, по умолчанию `api`, `api2`, `api3` на `x-hub.online`); `PORT` (по умолчанию 8787); `DATA_FILE` (по умолчанию `./data.json`).

  Пример это набросок, с которого можно копировать, а не продукт: лимитов частоты и настоящих аккаунтов нет. Цены живут только в его каталоге. Просроченный заказ он продолжает читать 24 часа, потому что банк может подтвердить поздно, но не бесконечно. Затем откройте http://localhost:8787. X-Hub шлёт вебхуки только на публичный `https`-адрес, поэтому `PUBLIC_URL` должен доходить до этого сервера (туннель или хост с TLS). Без вебхуков пример всё равно видит платёж: он читает его при каждой проверке заказа.
- [examples/web](examples/web/index.html): страница с тремя товарами на `mountXHubSheet`.
- [examples/unity](examples/unity/README.ru.md): Unity WebGL поверх моста. Пример, без поддержки.

## Документация X-Hub

[Создание платежа](https://docs.x-hub.online/payments/create/), [данные клиента](https://docs.x-hub.online/payments/client-data/), [статусы и крайние случаи](https://docs.x-hub.online/payments/edge-cases/), [подпись вебхука](https://docs.x-hub.online/webhooks/signature/), [доставка вебхуков и повторы](https://docs.x-hub.online/webhooks/delivery/), [возвраты](https://docs.x-hub.online/payments/refunds/), [коды ошибок](https://docs.x-hub.online/reference/errors/).

## Разработка

```bash
npm ci
npm run typecheck
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
npm pack
```

`npm test` собирает пакет, затем запускает юнит-тесты и проверки сборки (размер бандла, нет заголовка секрета мерчанта в браузерном бандле, нет импортов серверной части в веб-точке входа, примеры из документации компилируются). `npm run test:e2e` гоняет окно оплаты в браузере; скриншоты ложатся в `test/artifacts`. В рантайме нужен Node 20+, для разработки Node 22+.

## Лицензия

MIT, см. [LICENSE](LICENSE).
