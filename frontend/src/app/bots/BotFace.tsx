// The six bot faces, one per seat, so no two bots at a table look alike. Drawn in the avatar's text colour (dark ink on
// the seat colour); decoration only, like the avatar that holds them.
import type { ReactNode } from 'react';

const FACES: readonly ReactNode[] = [
  // calm: half-closed eyes, straight mouth
  <path key="calm" d="M9 18h8M23 18h8M15 28h10" />,
  // sharp: slanted brows over small eyes
  <g key="sharp">
    <path d="M8 12l9 3M32 12l-9 3M16 29h8" />
    <path d="M13 20.5v.5M27 20.5v.5" strokeWidth="5" />
  </g>,
  // wide-eyed: round eyes, open mouth
  <g key="wide">
    <circle cx="12.5" cy="17" r="4" />
    <circle cx="27.5" cy="17" r="4" />
    <ellipse cx="20" cy="29" rx="2.5" ry="3" fill="currentColor" />
  </g>,
  // wink: one eye shut, lopsided smile
  <g key="wink">
    <path d="M13 17.5v.5" strokeWidth="6" />
    <path d="M23 18q4-3.5 8 0M13 27q7 5 14 0" />
  </g>,
  // shades: sunglasses, half a smile
  <g key="shades">
    <path d="M7 14.5h26" />
    <path d="M9 15h8v3.5a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3zM23 15h8v3.5a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3z" fill="currentColor" />
    <path d="M16 29.5q5 .5 8-2" />
  </g>,
  // grin: laughing eyes, wide open smile
  <g key="grin">
    <path d="M8.5 18.5q4-5 8 0M23.5 18.5q4-5 8 0" />
    <path d="M12.5 25.5h15q-1.5 6.5-7.5 6.5t-7.5-6.5z" fill="currentColor" />
  </g>,
];

/** `index` = the seat's colour index (0-5), so face and colour always go together. */
export function BotFace({ index }: { index: number }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="size-full" data-face={index}>
      {FACES[index]}
    </svg>
  );
}
