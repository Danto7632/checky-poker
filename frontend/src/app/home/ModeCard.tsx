// ModeCard (components.md section 8): the whole card is one control — icon, title, one line of description, an
// optional meta line. A link to its screen, or (`onClick`) a button that opens a sheet on H-01 ("Play with
// friends" -> R-01). `tall` = two grid rows (the friends card, ui-spec H-01 layout).
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { Link } from 'react-router';

const CARD = 'flex min-h-30 flex-col gap-2 rounded-lg bg-raised p-5 text-left shadow-e1 transition-colors motion-transition hover:bg-input';

export interface ModeCardProps {
  icon: ReactNode;
  title: string;
  body: string;
  meta?: string | undefined;
  testId: string;
  to?: string;
  onClick?: () => void;
  tall?: boolean;
}

export function ModeCard({ to, onClick, icon, title, body, meta, testId, tall = false }: ModeCardProps) {
  const content = (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        {icon}
      </span>
      <span className="text-title-sm font-semibold text-foreground">{title}</span>
      <span className="text-body text-muted-foreground">{body}</span>
      {meta ? <span className="mt-auto text-small text-subtle">{meta}</span> : null}
    </>
  );
  const className = clsx(CARD, tall && 'md:row-span-2');
  return onClick !== undefined || to === undefined ? (
    <button type="button" onClick={onClick} data-testid={testId} className={className}>
      {content}
    </button>
  ) : (
    <Link to={to} data-testid={testId} className={className}>
      {content}
    </Link>
  );
}
