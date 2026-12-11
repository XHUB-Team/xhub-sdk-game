import { CSS } from './styles.js';
import { replaceScreen, runTransition } from './transitions.js';
import type { Theme } from './types.js';
import { h } from './views.js';

const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface SheetFrame {
  open(): void;
  close(): void;
  isOpen(): boolean;
  show(view: HTMLElement): void;
  setTheme(theme: Theme): void;
  setLabel(label: string): void;
  destroy(): void;
}

export function createFrame(opts: { gameElement?: HTMLElement; onClosed: () => void }): SheetFrame {
  const host = document.createElement('xhub-sheet');
  const root = host.attachShadow({ mode: 'open' });
  const scrim = h('div', { class: 'scrim', 'aria-hidden': 'true' });
  const grip = h('div', { class: 'grip', 'data-drag': true, 'aria-hidden': 'true' });
  const slot = h('div', { class: 'slot' });
  const dialog = h('dialog', { class: 'sheet' }, grip, slot);
  root.append(h('style', {}, CSS), scrim, dialog);
  document.body.append(host);

  let opener: Element | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let enterTimer: ReturnType<typeof setTimeout> | undefined;

  function open(): void {
    clearTimeout(closeTimer);
    if (!dialog.open) {
      opener = document.activeElement;
      fitToGame();
      dialog.show();
      void dialog.offsetHeight;
    }
    if (!dialog.hasAttribute('data-open')) {
      slot.setAttribute('data-entering', '');
      clearTimeout(enterTimer);
      enterTimer = setTimeout(() => slot.removeAttribute('data-entering'), 520);
    }
    dialog.setAttribute('data-open', '');
    scrim.setAttribute('data-open', '');
    if (opts.gameElement) opts.gameElement.inert = true;
    dialog.focus({ preventScroll: true });
  }

  function close(): void {
    if (!dialog.open || !dialog.hasAttribute('data-open')) return;
    dialog.removeAttribute('data-open');
    scrim.removeAttribute('data-open');
    if (opts.gameElement) opts.gameElement.inert = false;
    closeTimer = setTimeout(() => {
      dialog.close();
      dialog.style.translate = '';
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
      opts.onClosed();
    }, reducedMotion() ? 150 : 240);
  }

  function fitToGame(): void {
    if (!opts.gameElement) return;
    const r = opts.gameElement.getBoundingClientRect();
    dialog.style.left = `${Math.max(0, r.left)}px`;
    dialog.style.right = `${Math.max(0, window.innerWidth - r.right)}px`;
  }

  function show(view: HTMLElement): void {
    if (slot.contains(root.activeElement)) dialog.focus({ preventScroll: true });
    if (!dialog.hasAttribute('data-open')) replaceScreen(slot, view);
    else runTransition(slot, view, reducedMotion());
  }

  dialog.tabIndex = -1;
  scrim.addEventListener('click', close);
  window.addEventListener('resize', fitToGame);
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  let startY = 0;
  let lastY = 0;
  let lastT = 0;
  let speed = 0;
  let dragging = false;
  dialog.addEventListener('pointerdown', (e) => {
    const target = e.target as Element;
    if (!target.closest('[data-drag]') || target.closest('button, a')) return;
    dragging = true;
    startY = lastY = e.clientY;
    lastT = e.timeStamp;
    speed = 0;
    dialog.setPointerCapture(e.pointerId);
    dialog.setAttribute('data-dragging', '');
  });
  dialog.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dy = Math.max(0, e.clientY - startY);
    const dt = e.timeStamp - lastT;
    if (dt > 0) speed = (e.clientY - lastY) / dt;
    lastY = e.clientY;
    lastT = e.timeStamp;
    dialog.style.translate = `0 ${dy}px`;
  });
  const release = (e: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    dialog.removeAttribute('data-dragging');
    const dy = Math.max(0, e.clientY - startY);
    const visible = window.innerHeight - (dialog.getBoundingClientRect().top - dy);
    dialog.style.translate = '';
    if (dy > visible * 0.3 || (speed > 0.6 && dy > 24)) close();
  };
  dialog.addEventListener('pointerup', release);
  dialog.addEventListener('pointercancel', release);

  return {
    open,
    close,
    isOpen: () => dialog.open && dialog.hasAttribute('data-open'),
    show,
    setTheme(theme) {
      const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      host.dataset.theme = dark ? 'dark' : 'light';
    },
    setLabel(label) {
      dialog.setAttribute('aria-label', label);
    },
    destroy() {
      clearTimeout(closeTimer);
      clearTimeout(enterTimer);
      window.removeEventListener('resize', fitToGame);
      if (opts.gameElement) opts.gameElement.inert = false;
      host.remove();
    },
  };
}
