// H-01 "Have a room code?" (FS-JOIN-1, US6 AC1-AC3). The code is parsed by session's parseRoomCode (routes.v1:
// upper-case, spaces and hyphens removed, exactly 10 letters of 23456789ABCDEFGHJKMNPQRSTUVWXYZ) — loaded with the
// game services, so `parse` is async. Valid -> onJoin(code) (the caller navigates to /join with the code in router
// state — never in the URL). Invalid (E-JOIN-CODE-FORMAT) -> the inline error at once and no connection attempt. The
// one rule the screen applies itself is which sentence to show: a code that is not 10 characters once spaces and
// hyphens are gone gets "Room codes are 10 characters.", anything else "That code has a character we don't use…".
// Any other rejection is the parser's chunk not loading (the code may be fine): the in-place load failure of H-01
// (w5-r1-design-pre 1.3 — loadFail.title + Try again, like the R-01 sheet's), not a format error.
// The field is mono and shows letters upper-case; the hyphen of XXXXX-XXXXX is only for reading.
import { forwardRef, useId, useState, type FormEvent } from 'react';
import { useT } from '../i18n/useT';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';

/** session's parseRoomCode throws CheckyError E-JOIN-CODE-FORMAT; app cannot import the class, so match the code. */
const isFormatError = (e: unknown) => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'E-JOIN-CODE-FORMAT';

/** Display-only length rule for picking the error sentence (the parser decides validity). */
export function codeLengthOk(input: string): boolean {
  return input.replace(/[\s-]/g, '').length === 10;
}

export interface JoinCodeFieldProps {
  parse: (input: string) => Promise<string>;
  onJoin: (code: string) => void;
}

export const JoinCodeField = forwardRef<HTMLInputElement, JoinCodeFieldProps>(function JoinCodeField({ parse, onJoin }, ref) {
  const t = useT();
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<'length' | 'chars' | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const join = () => {
    if (busy) return;
    setBusy(true);
    parse(value).then(
      (code) => {
        setBusy(false);
        setError(null);
        setLoadFailed(false);
        onJoin(code);
      },
      (e: unknown) => {
        setBusy(false);
        const format = isFormatError(e);
        setLoadFailed(!format);
        setError(format ? (codeLengthOk(value) ? 'chars' : 'length') : null);
      },
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    join();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1" data-testid="H-01.join" noValidate>
      <label htmlFor={id} className="text-small font-medium text-muted-foreground">
        {t('home.code.label')}
      </label>
      <div className="flex gap-2">
        <input
          ref={ref}
          id={id}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
            setLoadFailed(false);
          }}
          placeholder={t('home.code.placeholder')}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={error !== null ? true : undefined}
          aria-describedby={error !== null ? `${id}-error` : undefined}
          className="h-11 min-w-0 flex-1 rounded-md border border-border-strong bg-input px-3 font-mono text-body tracking-wide text-foreground uppercase placeholder:text-muted-foreground aria-invalid:border-critical"
          data-testid="H-01.code"
        />
        <Button type="submit" loading={busy} data-testid="H-01.codeJoin">
          {t('home.code.join')}
        </Button>
      </div>
      {error !== null ? (
        <p id={`${id}-error`} className="text-small text-critical" data-testid="H-01.codeError">
          {t(error === 'length' ? 'home.code.err.length' : 'home.code.err.chars')}
        </p>
      ) : null}
      {loadFailed ? (
        <Banner
          tone="warn"
          testId="H-01.codeLoadFail"
          actions={
            <Button size="sm" onClick={join} loading={busy} data-testid="H-01.codeRetry">
              {t('fail.retry')}
            </Button>
          }
        >
          {t('loadFail.title')}
        </Banner>
      ) : null}
    </form>
  );
});
