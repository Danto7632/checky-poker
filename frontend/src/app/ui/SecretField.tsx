// SecretField (components.md 1.4, SC12): the API key input. Hidden by default (type=password) with a Show/Hide key
// IconButton; autocomplete, spellcheck and autocapitalize off; paste allowed.
// UNCONTROLLED on purpose (M33-11): no value/defaultValue prop — the owner reads `ref.current.value` and empties it
// right after every save attempt. A controlled input mirrors its value into the DOM `value` attribute, which would put
// the key into outerHTML (3-3 AC-6 checks both). The key therefore never enters React state, context, toasts or logs;
// only the visibility toggle is state.
import { forwardRef, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useT } from '../i18n/useT';
import { IconButton } from './IconButton';

export interface SecretFieldProps {
  label: string;
  /** Marks the field invalid (an empty save): the message, if any, is the owner's. */
  invalid?: boolean;
  describedBy?: string | undefined;
  testId?: string | undefined;
}

export const SecretField = forwardRef<HTMLInputElement, SecretFieldProps>(function SecretField({ label, invalid = false, describedBy, testId }, ref) {
  const t = useT();
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-small font-medium text-muted-foreground">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          ref={ref}
          id={id}
          type={shown ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          data-testid={testId}
          className={`h-11 min-w-0 flex-1 rounded-md border bg-input px-3 font-mono text-body text-foreground focus:border-foreground ${invalid ? 'border-critical' : 'border-border-strong'}`}
        />
        <IconButton label={t(shown ? 'keys.hide' : 'keys.show')} icon={shown ? <EyeOff width={20} height={20} /> : <Eye width={20} height={20} />} onClick={() => setShown((s) => !s)} data-testid={testId ? `${testId}Show` : undefined} />
      </div>
    </div>
  );
});
