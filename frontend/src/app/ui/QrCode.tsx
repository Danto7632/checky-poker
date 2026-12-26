// QrCode: an invite link as a scannable QR code (ui/qr encoder, level M). One inline SVG path (one 1x1 square per
// dark module) in a viewBox that includes the 4-module quiet zone, dark modules on a light rounded box — card ink on
// card face, the strongest pair in the tokens, so cameras read it in any theme. The size comes from `className`
// (a width); the SVG keeps the square ratio, so no layout shift. role img + aria-label: the label says what it is
// for ("Scan to join"); the link itself stays in the copyable field next to it.
import { useMemo } from 'react';
import { encodeQr } from './qr';

const QUIET = 4;

export interface QrCodeProps {
  text: string;
  label: string;
  className?: string | undefined;
}

/** "M x yh1v1h-1z" for every dark module, offset by the quiet zone. */
export function qrPath(grid: readonly (readonly boolean[])[]): string {
  let d = '';
  grid.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
    }),
  );
  return d;
}

export function QrCode({ text, label, className }: QrCodeProps) {
  const drawn = useMemo(() => {
    try {
      const grid = encodeQr(text);
      return { path: qrPath(grid), size: grid.length + QUIET * 2 };
    } catch {
      return null; // longer than version 6 holds: no code rather than a broken screen (the link field stays)
    }
  }, [text]);
  if (drawn === null) return null;
  const { path, size } = drawn;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={`block aspect-square rounded-md bg-card-face ${className ?? 'w-40'}`}
      data-testid="T-09.qr"
    >
      <path d={path} className="fill-suit-black" />
    </svg>
  );
}
