// Development diagnostics panel (exceptions section 4 "dev build panel", Q-004, api.config.v1 e2e_hooks.tap). Rendered
// only when `import.meta.env.DEV || flags.E2E` (TableScreen), so a release build has no code of it. It shows what
// session's dev tap recorded for this client: the last 20 envelopes it received (type + sequence s), the last s and
// the heartbeat gap. D29: on the host that is only its own local W.OUT views — guest-bound bytes are never decoded
// here or anywhere on the host's main thread. English only: a developer tool outside the shipped product (no i18n,
// not a C11 surface).
import { useState } from 'react';
import type { DevTap } from '@/session';
import { Toggle } from '../ui/Toggle';

export function DevPanel({ tap }: { tap: () => DevTap | null }) {
  const [open, setOpen] = useState(false);
  const data = tap();
  if (data === null) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="T-05.devPanel">
      <Toggle label="Dev panel" checked={open} onCheckedChange={setOpen} testId="T-05.devToggle" />
      {open ? (
        <div className="font-mono text-micro text-muted-foreground">
          <p>
            last s {data.lastS} · heartbeat gap {data.hbLatencyMs === null ? '—' : `${data.hbLatencyMs} ms`}
          </p>
          <table className="w-full" data-testid="T-05.devRows">
            <tbody>
              {data.envelopes.map((e, i) => (
                <tr key={i}>
                  <td className="pr-2">{e.s}</td>
                  <td>{e.t}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
