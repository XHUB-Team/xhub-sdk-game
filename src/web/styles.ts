export const CSS: string = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  pointer-events: none;
  --bg: #f5f5f6;
  --bg-card: #ffffff;
  --hover: #16161a0a;
  --line-strong: #16161a29;
  --text: #14171d;
  --text-dim: #55555e;
  --accent-fill: #2a75d8;
  --accent-text: #2a75d8;
  --accent-soft: #2a75d814;
  --on-accent: #ffffff;
  --focus: #2a75d866;
  --scrim: #05070a8c;
  --danger-bg: #fbeae8;
  --danger-text: #c4342b;
  --neutral-bg: #16161a0a;
  --neutral-ring: #16161a1f;
  --shadow: 0 -24px 48px -24px #16161a40, 0 0 0 1px #16161a0a;
  --pick-ring: #2a75d8;
  --pay-mir: #0f754e;
  --ease-out-soft: cubic-bezier(.22, 1, .36, 1);
  color-scheme: light;
}

:host([data-theme='dark']) {
  --bg: #15171c;
  --bg-card: #1d2027;
  --hover: #ffffff0f;
  --line-strong: #ffffff2e;
  --text: #eceef2;
  --text-dim: #a2a6b0;
  --accent-fill: #2a75d8;
  --accent-text: #6aa5f0;
  --accent-soft: #6aa5f01f;
  --danger-bg: #c4342b29;
  --danger-text: #f0817a;
  --neutral-bg: #ffffff0a;
  --neutral-ring: #ffffff24;
  --shadow: 0 -24px 48px -24px #000000a0, 0 0 0 1px #ffffff14;
  --pick-ring: #6aa5f0;
  --pay-mir: #ffffff;
  color-scheme: dark;
}

*, *::before, *::after { box-sizing: border-box; }

.scrim, .sheet {
  font-family: "General Sans", Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 16px;
  line-height: 1.4;
  color: var(--text);
  text-align: left;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
}

button { font: inherit; color: inherit; cursor: pointer; }
img, svg { display: block; max-width: 100%; }
p { margin: 0; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.scrim {
  position: fixed;
  inset: 0;
  background: var(--scrim);
  opacity: 0;
  pointer-events: none;
  transition: opacity .24s cubic-bezier(.4, 0, 1, 1);
}
.scrim[data-open] { opacity: 1; pointer-events: auto; transition: opacity .3s ease-out; }

.sheet {
  --compact: round(down, min(172px + max(16px, env(safe-area-inset-bottom)), 33.4dvh), 1px);
  --tall: round(down, 70dvh, 1px);
  position: fixed;
  inset: auto 0 0;
  width: 100%;
  max-width: 480px;
  height: var(--tall);
  margin: 0 auto;
  padding: 0;
  border: 0;
  border-radius: 20px 20px 0 0;
  background: var(--bg);
  box-shadow: var(--shadow);
  overflow: hidden;
  overscroll-behavior: contain;
  pointer-events: auto;
  transform: translateY(100%);
  transition: transform .24s cubic-bezier(.4, 0, 1, 1), translate .24s cubic-bezier(.4, 0, 1, 1);
}
.sheet[open] { display: block; }
.sheet:focus-visible { outline: none; }
.sheet[data-open] {
  transform: translateY(calc(var(--tall) - var(--compact)));
  transition: transform .48s cubic-bezier(.32, .72, 0, 1), translate .48s cubic-bezier(.32, .72, 0, 1);
}
.sheet[data-dragging] { transition: none; }

.grip {
  position: absolute;
  top: 0;
  left: 50%;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 96px;
  height: 12px;
  transform: translateX(-50%);
  touch-action: none;
  cursor: grab;
}
.grip::before { content: ""; width: 36px; height: 4px; border-radius: 16px; background: var(--line-strong); }

.slot { position: relative; height: var(--compact); overflow: hidden; }
.slot > [data-leaving] { position: absolute; inset: 0; pointer-events: none; }

.view {
  position: relative;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  gap: 8px;
  height: 100%;
  padding: 12px 16px max(16px, env(safe-area-inset-bottom));
}

.slot[data-entering] [data-stagger] { animation: stagger-in .26s ease-out both; }
.slot[data-entering] [data-stagger='0'] { animation-delay: .12s; }
.slot[data-entering] [data-stagger='1'] { animation-delay: .16s; }
.slot[data-entering] [data-stagger='2'] { animation-delay: .2s; }
@keyframes stagger-in { from { opacity: 0; transform: translateY(8px); } }

.icon-button {
  position: absolute;
  top: 10px;
  right: 4px;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: var(--text-dim);
  background: transparent;
}
.icon-button svg { width: 20px; height: 20px; }
.icon-button:active { background: var(--hover); }

.body { display: grid; align-content: center; min-height: 0; touch-action: none; }

.primary, .secondary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 4px 16px;
  border-radius: 14px;
  font-size: 16px;
  font-weight: 600;
  text-align: center;
  transition: transform .22s var(--ease-out-soft), background-color .15s;
  touch-action: manipulation;
}
.primary { border: 0; color: var(--on-accent); background: var(--accent-fill); }
.primary:disabled { cursor: default; opacity: .6; }
.secondary { border: 1px solid var(--line-strong); color: var(--text); background: transparent; }
.primary:active, .secondary:active { transform: scale(.97); transition-duration: .08s; }
.secondary:active { background: var(--hover); }

@media (hover: hover) {
  .icon-button:hover { color: var(--text); background: var(--hover); }
  .secondary:hover { background: var(--hover); }
  .method[aria-checked='false']:hover { background: var(--hover); }
}

.stack { display: grid; gap: 8px; }
.product { display: flex; align-items: flex-start; gap: 10px; padding-right: 36px; }
.art {
  flex: none;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  color: var(--accent-text);
  background: var(--accent-soft);
}
.art svg { width: 22px; height: 22px; }
.product-text { flex: 1 1 auto; min-width: 0; display: grid; align-content: center; min-height: 40px; }
.product-name { font-size: 15px; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; text-wrap: balance; }
.about { font-size: 13px; line-height: 1.25; color: var(--text-dim); overflow-wrap: anywhere; }

.methods { --gap: 8px; position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: var(--gap); }
.thumb {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc((100% - var(--gap)) / 2);
  border-radius: 10px;
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1.5px var(--pick-ring);
  transition: transform .3s var(--ease-out-soft);
  pointer-events: none;
}
.methods[data-pos='1'] .thumb { transform: translateX(calc(100% + var(--gap))); }
.method {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  height: 44px;
  padding: 0 8px;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: transparent;
  color: var(--text-dim);
  font-size: 15px;
  font-weight: 500;
  transition: border-color .24s var(--ease-out-soft), color .24s var(--ease-out-soft), background-color .14s, transform .22s var(--ease-out-soft);
  touch-action: manipulation;
}
.method[aria-checked='true'] { border-color: transparent; color: var(--text); }
.method:active { transform: scale(.97); }
.sbp-mark { flex: none; width: auto; height: 24px; }
.mir-mark { flex: none; width: 40px; height: auto; }

.line { display: flex; align-items: center; justify-content: center; gap: 12px; min-width: 0; padding: 0 36px; }
.line-start { justify-content: flex-start; padding: 0 36px 0 4px; }
.copy { display: grid; gap: 2px; min-width: 0; }
.title { font-size: 18px; font-weight: 600; line-height: 1.25; letter-spacing: -.01em; overflow-wrap: anywhere; }
.note { font-size: 14px; line-height: 1.3; color: var(--text-dim); overflow-wrap: anywhere; }
.text { min-width: 0; font-size: 14px; font-weight: 500; line-height: 1.25; overflow-wrap: anywhere; }
.actions { display: grid; gap: 6px; }

.mark { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; }
.mark svg { width: 20px; height: 20px; }
.neutral { color: var(--text-dim); background: var(--neutral-bg); box-shadow: inset 0 0 0 1px var(--neutral-ring); }

.wait { position: relative; flex: none; display: grid; place-items: center; width: 44px; height: 44px; }
.wait > img, .wait > svg:not(.done-ring) { width: 22px; height: auto; }
.wait::before { content: ""; position: absolute; inset: 0; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--accent-soft); }
.ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: conic-gradient(from 0turn, transparent 0 20%, var(--accent-text));
  mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px));
  animation: spin 1.1s linear infinite;
}
.wait:not(.done) > :not(.ring, .badge) { animation: breathe 2.2s ease-in-out infinite alternate; }
@keyframes breathe { to { transform: scale(.9); } }
@keyframes spin { to { transform: rotate(1turn); } }

.wait .art { width: 28px; height: 28px; border-radius: 8px; }
.wait .art svg { width: 18px; height: 18px; }

.badge {
  position: absolute;
  right: -2px;
  bottom: -2px;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  box-shadow: 0 0 0 2px var(--bg);
}
.badge svg { width: 12px; height: 12px; }
.ok { color: var(--on-accent); background: var(--accent-fill); animation: pop .5s var(--ease-out-soft) .38s both; }
.ok path { stroke-dasharray: 24; stroke-dashoffset: 24; animation: draw .45s .52s var(--ease-out-soft) forwards; }
.bad { color: #ffffff; background: var(--danger-text); animation: pop .5s var(--ease-out-soft) .3s both; }
@keyframes pop { 0% { transform: scale(.5); opacity: 0; } 60% { transform: scale(1.08); opacity: 1; } 100% { transform: scale(1); } }
@keyframes draw { to { stroke-dashoffset: 0; } }

.done-ring { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; color: var(--accent-fill); }
.done-ring circle {
  stroke-dasharray: 132;
  stroke-dashoffset: 132;
  transform: rotate(-90deg);
  transform-box: fill-box;
  transform-origin: center;
  animation: ring-draw .45s cubic-bezier(.65, 0, .35, 1) forwards;
}
@keyframes ring-draw { to { stroke-dashoffset: 0; } }
.wave {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-shadow: inset 0 0 0 2px var(--accent-fill);
  opacity: 0;
  animation: wave .7s ease-out .6s forwards;
}
@keyframes wave { from { opacity: .45; } to { opacity: 0; transform: scale(1.6); } }
.dots { position: absolute; inset: 0; }
.dots > * {
  --a: 0deg;
  position: absolute;
  top: 50%;
  left: 50%;
  width: 4px;
  height: 4px;
  margin: -2px 0 0 -2px;
  border-radius: 50%;
  background: var(--accent-fill);
  opacity: 0;
  transform: rotate(var(--a)) translateY(-22px);
  animation: dot .6s cubic-bezier(.22, 1, .36, 1) .6s forwards;
}
.dots > :nth-child(odd) { animation-delay: .64s; }
.dots > :nth-child(2) { --a: 45deg; }
.dots > :nth-child(3) { --a: 90deg; }
.dots > :nth-child(4) { --a: 135deg; }
.dots > :nth-child(5) { --a: 180deg; }
.dots > :nth-child(6) { --a: 225deg; }
.dots > :nth-child(7) { --a: 270deg; }
.dots > :nth-child(8) { --a: 315deg; }
@keyframes dot { from { opacity: .9; } to { opacity: 0; transform: rotate(var(--a)) translateY(-36px) scale(0); } }

.failed .done-ring { color: var(--danger-text); }
.failed .art { opacity: .55; filter: grayscale(1); }
.shake { animation: shake .42s .1s var(--ease-out-soft); }
@keyframes shake { 20%, 60% { transform: translateX(-3px); } 40%, 80% { transform: translateX(3px); } }

.letters > * { display: inline-block; animation: letter .38s cubic-bezier(.22, 1, .36, 1) calc(var(--i) * 28ms + 120ms) both; }
@keyframes letter { from { opacity: 0; transform: translateY(.45em); } }
.rise { animation: rise .5s .1s var(--ease-out-soft) both; }
@keyframes rise { from { transform: translateY(6px); opacity: 0; } }

.autoclose { position: relative; overflow: hidden; }
.autoclose::after {
  content: "";
  position: absolute;
  inset: auto 0 0;
  height: 3px;
  background: var(--on-accent);
  opacity: .28;
  transform-origin: left;
  animation: drain var(--autoclose) linear var(--autoclose-delay) both;
}
.autoclose[data-stopped]::after { animation-play-state: paused; opacity: 0; transition: opacity .2s; }
@keyframes drain { to { transform: scaleX(0); } }

@media (prefers-reduced-motion: reduce) {
  .scrim, .scrim[data-open], .sheet, .sheet[data-open] { transition: opacity .15s ease-out; }
  .sheet { opacity: 0; transform: translateY(calc(var(--tall) - var(--compact))); }
  .sheet[data-open] { opacity: 1; }
  .slot[data-entering] [data-stagger], .wait:not(.done) > :not(.ring, .badge), .wave, .dots > *, .letters > *,
  .ok, .bad, .rise, .shake, .autoclose::after, .thumb, .method, .primary, .secondary { animation: none; transition: none; }
  .ring { animation: spin 2.4s linear infinite; }
  .autoclose::after { opacity: 0; }
  .ok path, .done-ring circle { animation: none; stroke-dashoffset: 0; }
}
`;
