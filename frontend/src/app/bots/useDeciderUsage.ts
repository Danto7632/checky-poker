// The room decider's usage as React state (A-AI-BOT.usage): read once on mount, then on every {t:'usage'} event of
// decider.subscribe (a request going out, tokens reported, a raised cap). usage() returns a fresh copy each call, so
// it is kept in state rather than read through useSyncExternalStore (which needs a stable snapshot). Unsubscribed on
// unmount or when the decider changes (a new table).
import { useEffect, useState } from 'react';
import type { Usage } from '@checky/analysis';
import type { BotDecider } from '@/session';

export function useDeciderUsage(decider: BotDecider | null): Usage | null {
  const [usage, setUsage] = useState<Usage | null>(() => decider?.usage() ?? null);
  useEffect(() => {
    setUsage(decider?.usage() ?? null);
    if (decider === null) return undefined;
    return decider.subscribe((e) => {
      if (e.t === 'usage') setUsage(e.usage);
    });
  }, [decider]);
  return usage;
}

/** 80 % of the cap or more (DV10 warning band, components 6 CallCapNotice). */
export function nearCap(u: Usage): boolean {
  return u.cap > 0 && u.calls / u.cap >= 0.8;
}
