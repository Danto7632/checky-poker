// TableMenu "Host tools" (ui-spec T-05, components 3.14; FS-HOST-6/8, US12 AC4): only the friend-room host sees this
// section — a guest has no such section at all (hidden, not disabled). Rows:
//   Lock room (lock(on), "Players already seated can still reconnect.")
//   Change blinds — the four presets, from the next hand (setBlinds; Room shows "→ 100/200 next hand" meanwhile)
//   Bot chatter, Live odds (setOption — each device then computes only its own odds, SS21)
//   the pause row (shared with practice: PauseRow)
//   Make someone else the host (ux37 item 18: HandoverSheet)
//   Close room… (R-08)
// CLOSING_AFTER_HAND (the room closes when this hand ends): no pause row and no Change blinds — there is no next hand
// for them to act on (Jonnathan w5-r1-design-pre section 4 c); the rest stays.
import { useState, type ReactElement } from 'react';
import type { PlayerView } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';
import { BLIND_PRESETS } from '../room/presets';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { Toggle } from '../ui/Toggle';
import { formatChips } from './format';
import { HandoverSheet } from './HandoverSheet';
import { useTableActions } from './TableActionsContext';

export function HostTools({ view, pauseRow, close }: { view: PlayerView; pauseRow: ReactElement; close: () => void }) {
  const { t, lang } = useI18n();
  const { host, closeRoom } = useTableActions();
  const [handoverOpen, setHandoverOpen] = useState(false);
  if (host === null) return null;
  const { settings, locked, phase, pendingSettings } = view.room;
  const closing = phase === 'CLOSING_AFTER_HAND';
  // A tournament raises its own blinds by the level clock (ux37 item 10): no manual change.
  const tournament = settings.tournamentMinutes !== undefined;
  const blinds = pendingSettings ?? { sb: settings.sb, bb: settings.bb };
  const current = BLIND_PRESETS.findIndex(([sb, bb]) => sb === blinds.sb && bb === blinds.bb);
  return (
    <>
      <Toggle label={t('menu.lock')} description={t('menu.lock.sub')} checked={locked} onCheckedChange={(on) => host.lock(on)} testId="T-05.lock" />
      {closing || tournament ? null : (
        <div className="flex flex-col gap-1" data-testid="T-05.changeBlinds">
          <Segmented
            label={t('menu.changeBlinds')}
            value={String(current)}
            onChange={(v) => {
              const preset = BLIND_PRESETS[Number(v)];
              if (preset !== undefined) host.setBlinds(preset[0], preset[1]);
            }}
            options={BLIND_PRESETS.map(([sb, bb], i) => ({ value: String(i), label: `${formatChips(sb, lang)}/${formatChips(bb, lang)}`, testId: `T-05.blinds${bb}` }))}
          />
          <p className="text-small text-muted-foreground">{t('menu.changeBlinds.sub')}</p>
        </div>
      )}
      <Toggle
        label={t('menu.chatter')}
        description={t(settings.botChatter ? 'menu.chatter.on' : 'menu.chatter.off')}
        checked={settings.botChatter}
        onCheckedChange={(on) => host.setOption({ botChatter: on })}
        testId="T-05.chatter"
      />
      <Toggle label={t('menu.liveOdds')} checked={settings.liveEquity} onCheckedChange={(on) => host.setOption({ liveEquity: on })} testId="T-05.liveOdds" />
      {closing ? null : pauseRow}
      <Button variant="ghost" onClick={() => setHandoverOpen(true)} data-testid="T-05.handover">
        {t('handover.menu')}
      </Button>
      <HandoverSheet open={handoverOpen} onOpenChange={setHandoverOpen} view={view} host={host} />
      <Button
        variant="ghost"
        onClick={() => {
          close();
          closeRoom();
        }}
        data-testid="T-05.close"
      >
        {t('menu.close')}
      </Button>
    </>
  );
}
