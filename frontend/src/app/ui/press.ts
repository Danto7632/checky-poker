// M-PRESS on the first touch. Chrome turns :active on only when it is sure that a touch is not a scroll, about a tenth of
// a second late, and never for a quick tap; so whatever answers a press (theme.css .press, .press-icon, .grab, .range)
// is marked `data-pressed` here, on pointerdown. One set of listeners for the whole page. List rows (.press-row) stay
// with :active: they lie in scrolling lists, where every scroll would light one up.
const PRESSABLE = '.press, .press-icon, .grab, .range';
/** Held while it is dragged, wherever the finger goes. */
const HELD = '.grab, .range';
/** The finger may leave a button this far before the button lets go (px); coming back presses it again. */
const SLOP = 10;
/** A quick tap still shows (ms). */
const SHOWN = 90;

export function installPress(doc: Document = document): () => void {
  let pressed: { el: HTMLElement; id: number; at: number } | null = null;

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    const el = e.target.closest<HTMLElement>(PRESSABLE);
    if (el === null) return;
    pressed?.el.removeAttribute('data-pressed');
    pressed = { el, id: e.pointerId, at: e.timeStamp };
    el.setAttribute('data-pressed', '');
  };
  const move = (e: PointerEvent) => {
    if (pressed === null || pressed.id !== e.pointerId || pressed.el.matches(HELD)) return;
    const r = pressed.el.getBoundingClientRect();
    const over = e.clientX >= r.left - SLOP && e.clientX <= r.right + SLOP && e.clientY >= r.top - SLOP && e.clientY <= r.bottom + SLOP;
    pressed.el.toggleAttribute('data-pressed', over);
  };
  const up = (e: PointerEvent) => {
    if (pressed === null || pressed.id !== e.pointerId) return;
    const { el, at } = pressed;
    pressed = null;
    const left = SHOWN - (e.timeStamp - at);
    if (left <= 0) el.removeAttribute('data-pressed');
    else setTimeout(() => pressed?.el !== el && el.removeAttribute('data-pressed'), left);
  };

  // Capture: a component that stops an event still gets its feedback. Passive: nothing here delays a scroll.
  const how = { capture: true, passive: true } as const;
  doc.addEventListener('pointerdown', down, how);
  doc.addEventListener('pointermove', move, how);
  doc.addEventListener('pointerup', up, how);
  doc.addEventListener('pointercancel', up, how);
  return () => {
    doc.removeEventListener('pointerdown', down, how);
    doc.removeEventListener('pointermove', move, how);
    doc.removeEventListener('pointerup', up, how);
    doc.removeEventListener('pointercancel', up, how);
  };
}
