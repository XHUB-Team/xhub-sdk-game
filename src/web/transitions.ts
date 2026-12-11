const running = new WeakMap<HTMLElement, Animation[]>();

const DURATION_MS = 360;
const REDUCED_MS = 150;
const EASING = 'cubic-bezier(.33, 0, .2, 1)';

export function runTransition(slot: HTMLElement, next: HTMLElement, reducedMotion: boolean): void {
  for (const a of running.get(slot) ?? []) a.cancel();
  for (const el of slot.querySelectorAll(':scope > [data-leaving]')) el.remove();

  const leaving = [...slot.children] as HTMLElement[];
  for (const el of leaving) {
    el.setAttribute('data-leaving', '');
    el.setAttribute('aria-hidden', 'true');
    el.inert = true;
  }
  slot.prepend(next);

  const timing = { duration: reducedMotion ? REDUCED_MS : DURATION_MS, easing: reducedMotion ? 'linear' : EASING };
  const sharp = reducedMotion ? {} : { filter: 'blur(0px)' };
  const foggy = reducedMotion ? {} : { filter: 'blur(8px)' };
  const anims = [next.animate([{ opacity: 0, ...foggy }, { opacity: 1, ...sharp }], timing)];
  for (const el of leaving) {
    const out = el.animate([{ opacity: 1, ...sharp }, { opacity: 0, ...foggy }], { ...timing, fill: 'forwards' });
    out.onfinish = () => el.remove();
    anims.push(out);
  }
  running.set(slot, anims);
}

export function replaceScreen(slot: HTMLElement, next: HTMLElement): void {
  for (const a of running.get(slot) ?? []) a.cancel();
  running.delete(slot);
  slot.replaceChildren(next);
}
