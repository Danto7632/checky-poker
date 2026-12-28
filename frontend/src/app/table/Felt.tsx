// Felt (components.md 3.2): stadium shape (2:1 from 768 px; 3:2 rounded rect in portrait layout B), radial felt
// gradient and rail from tokens. The logo symbol lies between the board and my seat, never behind a card or a number, and
// only from 768 px: the phone felt has no free place for it (held sideways my cards lie there), nor has a replay's small one (`logo` false). Its size is theme.css `.table-felt` — the viewport
// budget of F-JN-B1 (A: height clamp(272, 100dvh - 414, 560) under the row's side cap; B: from the height left over),
// not a fixed chrome height. The old carbon texture hotlink is gone (US45 AC5).
import type { ReactNode } from 'react';
import { LogoSymbolPaths } from '../brand/Logo';

/** Percent of the height inside the rail: between the board's bottom edge and my seat at every felt size. */
const LOGO_Y = 83;

export function Felt({ children, logo = true }: { children: ReactNode; logo?: boolean }) {
  return (
    <div className="table-felt relative" data-testid="T-01.felt">
      <div className="absolute inset-0 rounded-lg border-(length:--rail-w) border-rail bg-[radial-gradient(ellipse_at_50%_45%,var(--felt-center),var(--felt-edge))] shadow-e2 md:rounded-pill flat:rounded-pill">
        {logo ? (
        <svg aria-hidden="true" viewBox="0 0 64 64" className="absolute left-1/2 hidden h-1/12 -translate-x-1/2 -translate-y-1/2 opacity-15 md:block flat:hidden" style={{ top: `${LOGO_Y}%` }}>
          <LogoSymbolPaths tone="onDark" />
        </svg>
        ) : null}
      </div>
      {children}
    </div>
  );
}
