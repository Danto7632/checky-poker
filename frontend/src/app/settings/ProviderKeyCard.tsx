// ProviderKeyCard (components.md section 8, ui-spec-settings-landing K-01; US21, US22, SS18, SS19). One provider:
// name, status badge, the key field, "Remember on this browser", Save and test / Test connection, the result line,
// "Get a key", and once saved "•••• last4" with Replace key and Delete key…
// Status (M33-06, D-33-6): Not set · Saved (on file, not tested since this page opened — keys.list() has it on mount;
// test results are never stored) · Connected (a test on this page succeeded) · Didn't connect. A key that is not
// remembered (or that the browser refused to store, E-KEY-STORAGE) also gets "This tab only".
// Save and test: keys.set(provider, key, {remember}) once, the field emptied right away (SC12 — the key is read from
// the uncontrolled SecretField and never kept), then testConnection(provider, model) once with the provider's default
// model (Local: the typed model). keys.set's E-KEY-STORAGE is not a test result: it shows keys.err.storage and the
// test still runs (the key works for this tab). A test is one request with a 10 s limit (the provider adapter's);
// meanwhile the button reads "Testing…" and is busy. The local card adds K-02 (LocalModelGuide).
// `onSaved` is the sheet mode's return path (a table or review screen gets back to where it was after a success).
// Only the latest test may report (R2 review m-1): Delete key…, a new Save and test, or the card going away (the sheet
// closed) while a test is out drop its answer — a key deleted mid-test must not turn "Connected" or call onSaved.
import { useEffect, useId, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { ProviderId } from '@checky/engine/protocol';
import { defaults } from '@/config';
import type { KeyListItem } from '@/ai';
import type { AiApi } from '../game-services';
import { useI18n, type MessageKey } from '../i18n/useT';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/Dialog';
import { SecretField } from '../ui/SecretField';
import { Toggle } from '../ui/Toggle';
import { KEY_PAGES } from './external-links';
import { failureKey, statusAfter, type KeyStatus } from './key-result';
import { DEFAULT_LOCAL_ENDPOINT, LocalModelGuide } from './LocalModelGuide';

const STATUS: Record<KeyStatus, { key: MessageKey; tone: 'neutral' | 'good' | 'critical' }> = {
  none: { key: 'keys.status.none', tone: 'neutral' },
  saved: { key: 'keys.status.saved', tone: 'neutral' },
  ok: { key: 'keys.status.ok', tone: 'good' },
  error: { key: 'keys.status.error', tone: 'critical' },
};

type Line = { kind: 'ok'; ms: number } | { kind: 'err'; key: MessageKey } | null;

/** Test id per provider in the "<screen>.<lowerCamel>" convention: K-01.saveTest + openai -> K-01.saveTestOpenai. */
export const tid = (base: string, provider: ProviderId) => `${base}${provider[0]!.toUpperCase()}${provider.slice(1)}`;

export interface ProviderKeyCardProps {
  provider: ProviderId;
  ai: AiApi;
  /** This provider's entry of keys.list() when the screen opened (null = none). */
  initial: KeyListItem | null;
  /** A save + successful test (sheet mode returns to the screen that opened it). */
  onSaved?: ((provider: ProviderId) => void) | undefined;
}

export function ProviderKeyCard({ provider, ai, initial, onSaved }: ProviderKeyCardProps) {
  const { t, lang } = useI18n();
  const field = useRef<HTMLInputElement>(null);
  const local = provider === 'local';
  const [item, setItem] = useState<KeyListItem | null>(initial);
  const [status, setStatus] = useState<KeyStatus>(initial === null ? 'none' : 'saved');
  const [editing, setEditing] = useState(initial === null);
  const [remember, setRemember] = useState<boolean>(initial?.remembered ?? defaults.DV26);
  const [storageFailed, setStorageFailed] = useState(false);
  const [testing, setTesting] = useState(false);
  const [line, setLine] = useState<Line>(null);
  const [empty, setEmpty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [endpoint, setEndpoint] = useState(initial?.endpoint ?? DEFAULT_LOCAL_ENDPOINT);
  const [model, setModel] = useState('');
  const [modelMissing, setModelMissing] = useState(false);
  const titleId = useId();
  const lineId = useId();
  // The number of the test whose answer still counts; bumping it drops any answer on its way.
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  const testModel = local ? model.trim() : (ai.models.list(provider).find((m) => m.default)?.id ?? '');

  const runTest = async () => {
    const mine = ++run.current;
    setTesting(true);
    setLine(null);
    const result = await ai.testConnection(provider, testModel);
    if (run.current !== mine) return;
    setTesting(false);
    setStatus(statusAfter(result));
    if (result.ok) {
      setLine({ kind: 'ok', ms: result.latencyMs });
      onSaved?.(provider);
    } else {
      setLine({ kind: 'err', key: failureKey(result.code, result.hint) });
    }
  };

  const saveAndTest = () => {
    const input = field.current;
    const key = input?.value.trim() ?? '';
    if (input !== null) input.value = ''; // emptied on every attempt, success or not (SC12)
    if (key === '' && !local) {
      setEmpty(true);
      input?.focus();
      return;
    }
    // Local: the model name is what the test asks Ollama for; without it there is nothing to test.
    if (local && model.trim() === '') {
      setModelMissing(true);
      return;
    }
    setEmpty(false);
    setModelMissing(false);
    const saved = ai.keys.set(provider, key, local ? { remember, endpoint: endpoint.trim() } : { remember });
    setStorageFailed(!saved.ok);
    setItem({ provider, last4: saved.last4, remembered: saved.ok && remember, endpoint: local ? endpoint.trim() : null });
    setEditing(false);
    void runTest();
  };

  const remove = () => {
    run.current += 1;
    setTesting(false);
    ai.keys.remove(provider);
    setItem(null);
    setStatus('none');
    setEditing(true);
    setLine(null);
    setStorageFailed(false);
  };

  const name = t(`keys.p.${provider}`);
  const badge = STATUS[status];
  const tabOnly = item !== null && (storageFailed || !item.remembered);
  const getKey = local ? null : KEY_PAGES[provider];
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3 rounded-lg bg-raised p-4" data-testid={tid('K-01.card', provider)}>
      <header className="flex flex-wrap items-center gap-2">
        <h3 id={titleId} className="text-body font-semibold">
          {local ? t('local.title') : name}
        </h3>
        <Badge tone={badge.tone} caps={false} data-testid={tid('K-01.status', provider)}>
          {t(badge.key)}
        </Badge>
        {tabOnly ? (
          <Badge tone="neutral" caps={false} data-testid={tid('K-01.tabOnly', provider)}>
            {t('keys.tabOnly')}
          </Badge>
        ) : null}
      </header>
      {status === 'saved' ? <p className="text-small text-muted-foreground">{t('keys.saved.hint')}</p> : null}
      {local ? <LocalModelGuide endpoint={endpoint} onEndpoint={setEndpoint} model={model} onModel={setModel} modelMissing={modelMissing} blocked={line?.kind === 'err' && line.key === 'local.err'} /> : null}
      {item !== null && !editing && !local ? (
        <p className="font-mono text-body" data-testid={tid('K-01.last4', provider)}>
          {`•••• ${item.last4}`}
        </p>
      ) : null}
      {editing || local ? (
        <>
          {/* Local (Ollama) needs no key; a key field is still offered for OpenAI-compatible servers that want one. */}
          <SecretField ref={field} label={t('keys.field')} invalid={empty} testId={tid('K-01.key', provider)} />
          <Toggle label={t('keys.remember')} description={t(remember ? 'keys.remember.on' : 'keys.remember.off')} checked={remember} onCheckedChange={setRemember} testId={tid('K-01.remember', provider)} />
        </>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {editing || local ? (
          <Button variant="secondary" loading={testing} onClick={saveAndTest} aria-describedby={line !== null ? lineId : undefined} data-testid={tid('K-01.saveTest', provider)}>
            {t(testing ? 'keys.testing' : 'keys.saveTest')}
          </Button>
        ) : (
          <>
            <Button variant="secondary" loading={testing} onClick={() => void runTest()} aria-describedby={line !== null ? lineId : undefined} data-testid={tid('K-01.test', provider)}>
              {t(testing ? 'keys.testing' : 'keys.test')}
            </Button>
            <Button variant="ghost" onClick={() => setEditing(true)} data-testid={tid('K-01.replace', provider)}>
              {t('keys.replace')}
            </Button>
          </>
        )}
        {item !== null ? (
          <Button variant="ghost" onClick={() => setConfirmDelete(true)} data-testid={tid('K-01.delete', provider)}>
            {t('keys.delete')}
          </Button>
        ) : null}
      </div>
      {/* The result line is a live status: read once when it changes (role=status), never a toast (patterns 4). */}
      <div role="status" id={lineId} className="text-small" data-testid={tid('K-01.result', provider)}>
        {line?.kind === 'ok' ? <p className="text-good">{t('keys.ok', { ms: new Intl.NumberFormat(lang).format(line.ms) })}</p> : null}
        {line?.kind === 'err' ? <p className="text-critical">{t(line.key)}</p> : null}
        {storageFailed ? <p className="text-warn">{t('keys.err.storage')}</p> : null}
      </div>
      {getKey !== null ? (
        <div className="flex flex-col gap-1">
          <a href={getKey} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 self-start text-small text-info underline" data-testid={tid('K-01.get', provider)}>
            {t('keys.get')}
            <ExternalLink aria-hidden="true" width={14} height={14} />
          </a>
          {provider === 'anthropic' ? <p className="text-small text-muted-foreground" data-testid="K-01.tipAnthropic">{t('keys.tip.anthropic')}</p> : null}
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('keys.del.title', { provider: name })}
        body={t('keys.del.body')}
        safeLabel={t('common.cancel')}
        confirmLabel={t('keys.del.cta')}
        onConfirm={remove}
        testId={tid('K-01.deleteDialog', provider)}
      />
    </section>
  );
}
