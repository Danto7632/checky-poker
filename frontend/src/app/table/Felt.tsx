// Felt (components.md 3.2): stadium shape (2:1 from 768 px; 3:2 rounded rect in portrait layout B), radial felt
// gradient and rail from tokens, the logo symbol watermark at 8%. Its size is theme.css `.table-felt` — the viewport
// budget of F-JN-B1 (A: height clamp(272, 100dvh - 414, 560) under the row's side cap; B: from the height left over),
// not a fixed chrome height. The old carbon texture hotlink is gone (US45 AC5).
import type { ReactNode } from 'react';
import { LogoSymbolPaths } from '../brand/Logo';

export function Felt({ children }: { children: ReactNode }) {
  return (
    <div className="table-felt relative" data-testid="T-01.felt">
      <div className="absolute inset-0 rounded-lg border-(length:--rail-w) border-rail bg-[radial-gradient(ellipse_at_50%_45%,var(--felt-center),var(--felt-edge))] shadow-e2 md:rounded-pill">
        <svg aria-hidden="true" viewBox="0 0 64 64" className="absolute top-1/2 left-1/2 w-1/6 -translate-x-1/2 -translate-y-1/2 opacity-8">
          <LogoSymbolPaths tone="onDark" />
        </svg>
      </div>
      {children}
    </div>
  );
}
