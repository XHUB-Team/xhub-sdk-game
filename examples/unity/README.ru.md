# Unity WebGL поверх моста v1

[English](README.md) | Русский

**Пример, без поддержки.** Он показывает форму интеграции с движком; C#-файл в CI не собирается, тестом покрыт только jslib. Unity SDK нет: копируйте нужное и отвечайте за это сами.

Что он делает: токен игрока держит игра, окно оплаты работает на WebGL-странице. Окно просит вызовы бэкенда через `request`, `XHubPay.cs` выполняет их с токеном и отвечает через `reply`. Окно токена не видит.

## Файлы

- `XHubPay.cs`: `Init(backendUrl, token)`, `Buy(productId, title, description, done)`, `Close()`, `Resume()`.
- `XHubPay.jslib`: положите в `Assets/Plugins/WebGL/`.

## Страница

В своём WebGL-шаблоне после загрузчика Unity положите собранный `dist/web/index.js` пакета рядом с `index.html` под именем `xhub-sheet.js` и добавьте:

```html
<script type="module">
  import { bridgeGameBackend, mountXHubSheet } from './xhub-sheet.js';

  window.XHubHost = {
    post(json) {
      const msg = JSON.parse(json);
      if (msg.type === 'open_url') window.open(msg.url, '_blank', 'noopener');
      else window.XHubToUnity?.(json);
    },
  };
  mountXHubSheet({ backend: bridgeGameBackend(), locale: 'ru', container: document.querySelector('#unity-canvas') });
</script>
```

`window.XHubHost` должен существовать до `mountXHubSheet`: по нему окно узнаёт, что работает через мост. Страницу оплаты открывает сама страница по `open_url`. Окно уже проверило хост (встроенный список и ваши `extraOrigins`), поэтому проверка здесь не нужна; если добавляете свою, берите тот же список. `open_url` приходит после того, как бэкенд ответил на `pay`, то есть через мгновение после касания, поэтому браузер может заблокировать новое окно; «Открыть оплату снова» в окне это новое касание, и оно работает.

Вызывайте `XHubPay.Buy` только после того, как этот скрипт отработал (`mountXHubSheet` создаёт `window.XHubSheet`). Если вызвать раньше, `Buy` сразу завершится с `failed` и `NOT_MOUNTED` и не повиснет занятым; чище, если страница сообщит Unity, когда окно смонтировано, и только тогда включит вашу кнопку покупки.

Сторона C# добавляет `status` (HTTP-статус) в каждый `reply`, поэтому 401 или 403 от вашего бэкенда показывает в окне «недоступно». Окно ждёт `reply` 20 с; `UnityWebRequest` здесь истекает через 15 с.

Затем в C#:

```csharp
XHubPay.Init("https://game.example.com/api", playerToken);
XHubPay.Buy("gems_100", "100 gems", "A small pouch", result =>
{
    RefreshInventoryFromBackend();
});
```

`Init` принимает корень вашего бэкенда (тот, что `examples/node` отдаёт под `/api`) и токен сессии игрока. `Buy` открывает окно; результат не последнее слово: на `closed` или `failed` спросите бэкенд позже ещё раз. `"paid"` значит, что ваш бэкенд увидел платёж: товар берите с бэкенда, не из этого результата. `Close()` закрывает окно.

Вызывайте `XHubPay.Resume()` из `OnApplicationFocus(true)`: игра снова на переднем плане, и окно сразу проверяет заказ.

## Плагин и путь запроса

`XHubPay.jslib` написан только на ES5: Unity прогоняет файлы `.jslib` через собственный оптимизатор. Он передаёт сообщения окна в C# через `window.XHubToUnity`. Если ответ бэкенда не JSON (HTML-страница 502, пустой ответ), `XHubPay.cs` отправляет его как `bodyText`, а jslib превращает его в неудачный `reply`, так что окно сразу показывает ошибку, а не ждёт свой таймаут в 20 с. Если страница ещё не смонтировала окно, на `open` приходит `closed` с `NOT_MOUNTED`, иначе `Buy` отвечал бы `busy` вечно. Когда ответа нет вовсе, у `reply` нет тела, и окно показывает «нет связи» с повтором.

## Телефоны

В WebView Android или iOS действует тот же протокол: передайте объект с `post(json)` как `window.XHubHost` до того, как страница смонтирует окно, вызывайте `window.XHubSheet.deliver(msg)` через `evaluateJavascript` и открывайте `open_url` в системном браузере (окно уже проверило хост; присылайте `status` в каждом `reply`).
