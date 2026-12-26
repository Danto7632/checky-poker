// Motion values for script-driven animation (motion-spec section 5): durations and easings are read from the CSS
// tokens, never repeated here, so the reduced-motion values of tokens.css apply as well.
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface MotionTokens {
  instant: number;
  fast: number;
  base: number;
  slow: number;
  stagger: number;
  easeOut: string;
  easeIn: string;
  easeInOut: string;
  easeLand: string;
  easeSpring: string;
}

/** "320ms" or ".32s" (a CSS minifier may rewrite the unit) -> 320. */
export function parseMs(value: string): number {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return 0;
  return value.trim().endsWith('ms') ? n : n * 1000;
}

export function motionTokens(): MotionTokens {
  const css = getComputedStyle(document.documentElement);
  const ms = (name: string) => parseMs(css.getPropertyValue(name));
  // animate() throws on an empty easing, which is what a page without tokens.css (a unit test) returns.
  const ease = (name: string) => css.getPropertyValue(name).trim() || 'linear';
  return {
    instant: ms('--dur-instant'),
    fast: ms('--dur-fast'),
    base: ms('--dur-base'),
    slow: ms('--dur-slow'),
    stagger: ms('--stagger'),
    easeOut: ease('--ease-out'),
    easeIn: ease('--ease-in'),
    easeInOut: ease('--ease-in-out'),
    easeLand: ease('--ease-land'),
    easeSpring: ease('--ease-spring'),
  };
}

/** Whether `el` is drawn and can be animated: false without layout (unit tests), WAAPI or a visible tab. */
export function canAnimate(el: HTMLElement): boolean {
  return typeof el.animate === 'function' && !document.hidden && el.getBoundingClientRect().width > 0;
}

/**
 * Exit fade for an element React is removing: call it from the layout-effect cleanup, while the element is still in the
 * page. A silent copy stays behind for --dur-fast and removes itself, so the state never waits for the animation.
 */
export function fadeOutCopy(el: HTMLElement | null): void {
  if (el === null || el.parentElement === null || !canAnimate(el)) return;
  const { fast, easeIn } = motionTokens();
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute('data-testid');
  copy.setAttribute('aria-hidden', 'true');
  copy.style.animation = 'none';
  el.parentElement.append(copy);
  copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fast, easing: easeIn, fill: 'forwards' }).onfinish = () => copy.remove();
}
