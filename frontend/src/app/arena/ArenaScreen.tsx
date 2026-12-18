// /arena (routes.v1 R-ARENA, behind VITE_FEATURE_ARENA; FS-ARENA-1..3, US47, SS30). Lazy behind GateRoute; session and
// ai only through game services. A-01 (ArenaSetup) -> "Start watching" makes a decider of its own for this arena
// (usage and the cap count per room) and createArenaClient({settings, bots, deps}) -> A-02 (ArenaTable). Stop watching
// = leave() then dispose (once) and home; leaving the route disposes too. The K-01 sheet opens over either step
// (A-01 "Add an AI key", A-02 "Open AI keys").
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { BotSpec } from '@checky/engine/protocol';
import type { ArenaTableClient, BotDecider } from '@/session';
import { loadGameServices } from '../composition';
import type { AiApi } from '../game-services';
import { useI18n } from '../i18n/useT';
import { useGameServices } from '../room/useGameServices';
import { KeysSheet } from '../settings/KeysSection';
import { LoadFailScreen } from '../shell/LoadFailScreen';
import { useServices } from '../shell/ServicesProvider';
import { ArenaSetup } from './ArenaSetup';
import { arenaSettings, ArenaTable } from './ArenaTable';

type Phase = { kind: 'setup'; error: string | null } | { kind: 'starting' } | { kind: 'watching'; client: ArenaTableClient; decider: BotDecider };

export default function ArenaScreen() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { services } = useServices();
  const [game, retryGame] = useGameServices();
  const [phase, setPhase] = useState<Phase>({ kind: 'setup', error: null });
  const [keysOpen, setKeysOpen] = useState(false);
  const [, setKeysVersion] = useState(0);
  const client = useRef<ArenaTableClient | null>(null);
  useEffect(
    () => () => {
      client.current?.dispose();
      client.current = null;
    },
    [],
  );
  const ai: AiApi | null = game.kind === 'ready' ? game.game.ai : null;

  const start = (bots: BotSpec[]) => {
    if (game.kind !== 'ready') return;
    setPhase({ kind: 'starting' });
    try {
      const decider = game.game.createRoomDecider();
      const made = game.game.createArena(arenaSettings(bots.length), bots, decider);
      client.current = made;
      setPhase({ kind: 'watching', client: made, decider });
    } catch {
      // No arena was made (E-ENG-INVALID-INIT, or the tab's Worker could not start): say so, keep the setup.
      setPhase({ kind: 'setup', error: t('closed.title.worker_fatal') });
    }
  };
  const leave = () => {
    const c = client.current;
    void (c ? c.leave().catch(() => undefined) : Promise.resolve()).finally(() => {
      c?.dispose();
      client.current = null;
      void navigate('/app');
    });
  };
  const keys = (
    <KeysSheet
      open={keysOpen}
      onOpenChange={(o) => {
        setKeysOpen(o);
        if (!o) setKeysVersion((v) => v + 1);
      }}
      ai={ai}
      onSaved={() => {
        setKeysOpen(false);
        setKeysVersion((v) => v + 1);
      }}
    />
  );

  if (game.kind === 'failed') return <LoadFailScreen onRetry={() => loadGameServices(services).then(retryGame)} onHome={() => void navigate('/app', { replace: true })} />;
  if (phase.kind === 'watching') {
    return (
      <>
        <ArenaTable client={phase.client} decider={phase.decider} onLeave={leave} onOpenKeys={() => setKeysOpen(true)} />
        {keys}
      </>
    );
  }
  return (
    <>
      <ArenaSetup ai={ai} busy={phase.kind === 'starting' || game.kind !== 'ready'} error={phase.kind === 'setup' ? phase.error : null} onStart={start} onOpenKeys={() => setKeysOpen(true)} />
      {keys}
    </>
  );
}
