// The page's game services (session + ai), for the friend-room screens. Behind the gate they are normally loaded
// already by the shell warm-up (practice/warmup.ts), so this resolves on the next microtask; `failed` means the chunk
// itself could not be loaded (composition forgets a failed import, so `retry` imports again).
import { useCallback, useEffect, useState } from 'react';
import { loadGameServices } from '../composition';
import type { GameServices } from '../game-services';
import { useServices } from '../shell/ServicesProvider';

export type GameState = { kind: 'loading' } | { kind: 'ready'; game: GameServices } | { kind: 'failed' };

export function useGameServices(): [GameState, () => void] {
  const { services } = useServices();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<GameState>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    setState((s) => (s.kind === 'ready' ? s : { kind: 'loading' }));
    loadGameServices(services).then(
      (game) => live && setState({ kind: 'ready', game }),
      () => live && setState({ kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [services, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return [state, retry];
}
