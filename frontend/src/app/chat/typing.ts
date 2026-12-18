// "Is the user typing in chat right now?" for the reveal's input protection (ui-spec T-02: within 3 s of typing, the
// side panel does not switch to Bot thoughts and the < 1024 sheet does not rise — only the tab badge pulses). The
// composer stamps every keystroke; the reveal asks once, when a result with reveals arrives.
// ponytail: one stamp per page (module state) — right while a tab shows one table at a time; key it by table if two
// chat composers ever share a page.
let lastTypedAt = Number.NEGATIVE_INFINITY;

export function noteTyping(now: number = Date.now()): void {
  lastTypedAt = now;
}

export function typedWithin(ms: number, now: number = Date.now()): boolean {
  return now - lastTypedAt < ms;
}
