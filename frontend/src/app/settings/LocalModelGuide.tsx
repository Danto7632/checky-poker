// K-02 local model (ui-spec-settings-landing K-02, US23, D23; behind VITE_FEATURE_LOCAL_LLM — the whole card is
// absent when the flag is off, ADR-0012). Inside the Local card: "Checked in Chrome…", the endpoint (default
// http://localhost:11434/v1 — saved with keys.set('local', …, {endpoint}), the only place the adapter reads it,
// D-33-3), the model name (typed: Local has no model list), and the two-step checklist. Step 1 names this app's origin,
// with a copy button; a refused clipboard selects the origin text and says so in a toast (E-UI-CLIPBOARD, the
// invite's recovery path, M3A-16). A copy that worked reads "Copied" for 2 s with a polite announcement, as the invite
// card does (M-COPY), and the button is described by the origin it copies — a screen reader's button list would
// otherwise hold a bare "Copy" (design-pre §11.1, components §1 "verb + object"). When the test was blocked
// (E-LLM-LOCAL-BLOCKED) the checklist is highlighted and "Ollama docs" is offered; the result line itself
// (local.err) is the card's.
import { useEffect, useId, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useT } from '../i18n/useT';
import { COPIED_MS, copyText } from '../room/copy';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { showToast } from '../ui/Toast';
import { OLLAMA_DOCS } from './external-links';

export const DEFAULT_LOCAL_ENDPOINT = 'http://localhost:11434/v1';

export interface LocalModelGuideProps {
  endpoint: string;
  onEndpoint: (v: string) => void;
  model: string;
  onModel: (v: string) => void;
  /** The model name was empty on Save and test. */
  modelMissing: boolean;
  /** The last test was E-LLM-LOCAL-BLOCKED. */
  blocked: boolean;
}

export function LocalModelGuide({ endpoint, onEndpoint, model, onModel, modelMissing, blocked }: LocalModelGuideProps) {
  const t = useT();
  const listId = useId();
  const originId = useId();
  const originText = useRef<HTMLElement>(null);
  const origin = window.location.origin;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);
  const copyOrigin = () =>
    void copyText(origin).then((ok) => {
      if (ok) return setCopied(true);
      const el = originText.current;
      if (el !== null) window.getSelection()?.selectAllChildren(el);
      showToast(t('invite.clipboardFail'));
    });
  return (
    <div className="flex flex-col gap-3" data-testid="K-02.guide">
      <p className="text-small text-muted-foreground">{t('local.chrome')}</p>
      <Field label={t('local.endpoint')} value={endpoint} onChange={(e) => onEndpoint(e.target.value)} spellCheck={false} autoCapitalize="off" inputMode="url" testId="K-02.endpoint" />
      <Field label={t('local.model')} value={model} onChange={(e) => onModel(e.target.value)} spellCheck={false} autoCapitalize="off" aria-invalid={modelMissing ? true : undefined} testId="K-02.model" />
      <ol id={listId} className={`flex list-decimal flex-col gap-2 rounded-md border py-3 pr-3 pl-8 text-small ${blocked ? 'border-critical' : 'border-border'}`} data-testid="K-02.steps" data-blocked={blocked}>
        <li>
          <p>{t('local.step1', { origin })}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <code ref={originText} id={originId} className="font-mono break-all" data-testid="K-02.origin">
              {origin}
            </code>
            <Button size="sm" onClick={copyOrigin} aria-describedby={originId} data-testid="K-02.copyOrigin">
              {copied ? t('invite.copied') : t('local.copy')}
            </Button>
            <span aria-live="polite" className="sr-only">
              {copied ? t('invite.copied') : ''}
            </span>
          </p>
        </li>
        <li>{t('local.step2')}</li>
      </ol>
      {blocked ? (
        <a href={OLLAMA_DOCS} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 self-start text-small text-info underline" data-testid="K-02.docs">
          {t('local.docs')}
          <ExternalLink aria-hidden="true" width={14} height={14} />
        </a>
      ) : null}
    </div>
  );
}
