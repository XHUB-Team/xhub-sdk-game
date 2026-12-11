# Unity WebGL over bridge v1

English | [Русский](README.ru.md)

**Example, not supported.** It shows the shape of an engine integration; the C# file is not built in CI, only the jslib is covered by a test. There is no Unity SDK: copy what you need and own it.

What it does: the game holds the player token, the sheet runs on the WebGL page. The sheet asks for backend calls with `request`, `XHubPay.cs` makes them with the token and answers with `reply`. The sheet never sees the token.

## Files

- `XHubPay.cs`: `Init(backendUrl, token)`, `Buy(productId, title, description, done)`, `Close()`, `Resume()`.
- `XHubPay.jslib`: put it into `Assets/Plugins/WebGL/`.

## The page

In your WebGL template, after the Unity loader, ship the built `dist/web/index.js` of the package next to `index.html` as `xhub-sheet.js` and add:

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

`window.XHubHost` must exist before `mountXHubSheet`: that is how the sheet knows it runs over the bridge. The page opens the payment itself on `open_url`. The sheet has already checked the host (built-in list and your `extraOrigins`), so no check is needed there; if you add one, use the same list. `open_url` arrives after the backend answers `pay`, a moment after the tap, so a browser may block the new window; "Open payment again" in the sheet is a fresh tap and works.

Call `XHubPay.Buy` only after this script has run (`mountXHubSheet` creates `window.XHubSheet`). If it runs earlier, `Buy` ends at once with `failed` and `NOT_MOUNTED` instead of staying busy; the cleaner way is to let the page tell Unity when the sheet is mounted, and enable your Buy button then.

The C# side adds `status` (the HTTP status) to every `reply`, so a 401 or 403 from your backend shows the sheet "unavailable". The sheet waits 20 s for a `reply`; the `UnityWebRequest` here times out after 15 s.

Then in C#:

```csharp
XHubPay.Init("https://game.example.com/api", playerToken);
XHubPay.Buy("gems_100", "100 gems", "A small pouch", result =>
{
    RefreshInventoryFromBackend();
});
```

`Init` takes the root of your backend (the one `examples/node` serves under `/api`) and the player session token. `Buy` opens the sheet; the result is not the last word: on `closed` or `failed` ask your backend again later. `"paid"` means your backend saw the payment: take the goods from your backend, not from this result. `Close()` closes the sheet.

Call `XHubPay.Resume()` from `OnApplicationFocus(true)`: the game is in the foreground again and the sheet checks the order at once.

## The plugin and the request path

`XHubPay.jslib` is written in ES5 only: Unity runs `.jslib` files through its own optimizer. It hands the sheet's messages to C# through `window.XHubToUnity`. If the backend answer is not JSON (an HTML 502 page, an empty answer), `XHubPay.cs` sends it as `bodyText` and the jslib turns it into a failed `reply`, so the sheet shows an error at once instead of waiting for its 20 s timeout. If the page has not mounted the sheet yet, an `open` is answered with `closed` and `NOT_MOUNTED`, or `Buy` would answer `busy` for ever. When there is no answer at all, the reply has no body and the sheet shows "no connection" with a retry.

## Phones

In an Android or iOS WebView the same protocol applies: inject an object with `post(json)` as `window.XHubHost` before the page mounts the sheet, call `window.XHubSheet.deliver(msg)` with `evaluateJavascript`, and open `open_url` in the system browser (the sheet has already checked the host; send `status` in every `reply`).
