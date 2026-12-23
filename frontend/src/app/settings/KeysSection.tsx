// K-01 AI keys (ui-spec-settings-landing K-01 · K-02; FS-KEY-1..4). Two modes, same content:
//   page   S-01 #keys: SettingsScreen draws the heading and loads KeysCards from this module's own chunk
//   sheet  KeysSheet over the screen that needs a key (table "Open AI keys", AddSeatMenu "Add an AI key first", PR-01
//          and A-01 key links) — never a route change, which would unmount a host's table (design-handoff 4.1).
//          After a save whose test succeeded, `onSaved` returns the user to where they were (C-AC3).
// Content: the intro (the empty state is just this with every card "Not set"), the three notices that are always
// visible (stored only here · sent only to the chosen provider · billed to your account — AC-2, D31 P8), one
// ProviderKeyCard per provider (Local only when VITE_FEATURE_LOCAL_LLM is on) and where usage is shown.
// The BYOK API comes from game services (loaded after the gate — no @/ai import here, SS2 rule 3). Loading: nothing
// (it is normally already warm); failed: the inline "This screen didn't load" + Try again (fragment rule, 1.3).
import { useEffect } from 'react';
import type { ProviderId } from '@checky/engine/protocol';
import { flags } from '@/config';
import type { AiApi } from '../game-services';
import { useT } from '../i18n/useT';
import { LegalLink } from '../legal/LegalLink';
import { useGameServices } from '../room/useGameServices';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { ProviderKeyCard } from './ProviderKeyCard';

const CLOUD: readonly ProviderId[] = ['openai', 'anthropic', 'gemini'];

interface CardsProps {
  onSaved?: ((p: ProviderId) => void) | undefined;
  /** Page mode: the cards are drawn (S-01 scrolls to its hash again — the cards pushed #help down). */
  onShown?: (() => void) | undefined;
}

function Cards({ ai, onSaved, onShown }: CardsProps & { ai: AiApi }) {
  const t = useT();
  const list = ai.keys.list();
  useEffect(() => {
    onShown?.();
  }, [onShown]);
  const providers = flags.FEATURE_LOCAL_LLM ? [...CLOUD, 'local' as const] : CLOUD;
  return (
    <div className="flex flex-col gap-4" data-testid="K-01.cards">
      <p className="text-body text-muted-foreground">{t('keys.intro')}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-small text-muted-foreground" data-testid="K-01.notices">
        <li>{t('keys.n.local')}</li>
        <li>{t('keys.n.provider')}</li>
        <li>{t('keys.n.billing')}</li>
      </ul>
      {/* What the notice says about AI keys and providers, in full (w5-r4-design-pre §1.7 — new tab, see LegalLink). */}
      <p className="text-small" data-testid="K-01.privacy">
        <LegalLink page="privacy" anchor="ai" />
      </p>
      {providers.map((p) => (
        <ProviderKeyCard key={p} provider={p} ai={ai} initial={list.find((k) => k.provider === p) ?? null} onSaved={onSaved} />
      ))}
      <p className="text-small text-muted-foreground">{t('keys.usageWhere')}</p>
    </div>
  );
}

/** The cards with the API from game services (page mode, and sheets opened where it is not loaded yet). */
function FromGame({ onSaved, onShown }: CardsProps) {
  const t = useT();
  const [game, retry] = useGameServices();
  if (game.kind === 'ready') return <Cards ai={game.game.ai} onSaved={onSaved} onShown={onShown} />;
  if (game.kind !== 'failed') return null;
  return (
    <Banner tone="warn" testId="K-01.loadFail" actions={<Button size="sm" onClick={retry}>{t('fail.retry')}</Button>}>
      {t('loadFail.title')}
    </Banner>
  );
}

function LoadedCards({ ai, ...rest }: CardsProps & { ai?: AiApi | null | undefined }) {
  return ai ? <Cards ai={ai} {...rest} /> : <FromGame {...rest} />;
}

/** S-01 #keys's content (settings/load.ts loadKeysCards). */
export function KeysCards({ onShown }: { onShown?: (() => void) | undefined }) {
  return <LoadedCards onShown={onShown} />;
}

export interface KeysSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Already loaded (a table has it); otherwise loaded from game services. */
  ai?: AiApi | null | undefined;
  /** A key was saved and its test succeeded: the opener closes the sheet and carries on (e.g. AddBotSheet). */
  onSaved?: ((provider: ProviderId) => void) | undefined;
}

export function KeysSheet({ open, onOpenChange, ai, onSaved }: KeysSheetProps) {
  const t = useT();
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('keys.title')} closeLabel={t('common.close')} testId="K-01.sheet">
      <LoadedCards ai={ai} onSaved={onSaved} />
    </Sheet>
  );
}
