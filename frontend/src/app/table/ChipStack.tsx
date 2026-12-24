// A pile of chips next to an amount: 1 to 8 chips, more for a bigger amount (format.chipLevel, counted in big blinds).
// The colours climb with the pile, two chips each: blue, red, green, black. A picture only; the number beside it is
// what is read. TableMotion copies these piles for chips on the move.
import { clsx } from 'clsx';
import { CHIP_LEVELS } from './format';

const COLOURS = ['fill-(--suit-blue)', 'fill-(--suit-red)', 'fill-(--suit-green)', 'fill-(--ink-800)'] as const;
/** Drawing units: one chip is 24 wide, its face 9 high, its edge 3.5; each further chip adds 4. */
const STEP = 4;
const height = (level: number) => 13 + (level - 1) * STEP;

export function ChipStack({ level, className }: { level: number; className?: string }) {
  const h = height(level);
  return (
    <svg aria-hidden="true" viewBox={`0 0 24 ${h}`} className={clsx('h-auto w-4.5 shrink-0 md:w-5.5', className)} data-chip-level={level}>
      {Array.from({ length: level }, (_, i) => {
        const y = h - 8.5 - i * STEP; // the middle of this chip's face
        const colour = COLOURS[Math.min(COLOURS.length - 1, Math.floor(i / 2))];
        return (
          <g key={i}>
            <path d={`M1 ${y}v3.5a11 4.5 0 0 0 22 0v-3.5z`} className={clsx(colour, 'stroke-background')} strokeWidth="0.75" />
            <path d={`M6 ${y + 3.8}v3M12 ${y + 4.6}v3M18 ${y + 3.8}v3`} className="stroke-card-face" strokeWidth="2.5" />
            <ellipse cx="12" cy={y} rx="11" ry="4.5" className={clsx(colour, 'stroke-background')} strokeWidth="0.75" />
            <ellipse cx="12" cy={y} rx="7.5" ry="2.7" className="fill-none stroke-card-face" strokeWidth="1.25" strokeDasharray="4 2.5" />
          </g>
        );
      })}
    </svg>
  );
}

/** Every pile once, hidden: what TableMotion clones. */
export function ChipStackTemplates() {
  return Array.from({ length: CHIP_LEVELS }, (_, i) => <ChipStack key={i} level={i + 1} />);
}
