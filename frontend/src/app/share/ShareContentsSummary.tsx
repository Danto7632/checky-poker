// What a share link holds and leaves out (SH-01, ui-spec, US38 AC2), read from encodeShare's `contents` counts — the
// screen never decides what the encoder puts in.
//   In the link   my cards (heroCards) · the board and every action · the bots' cards, thoughts and chat ({n} =
//                 botCount, en singular for one bot)
//   Left out      other players' names as Player A, B… ({n} = anonymizedHumans — other people's seats, p4 S-AH) · my
//                 nickname (I am "Hero", only when I had a seat) · hidden cards · chat between people
// Bot text can quote what people typed at the table (lead R1-L4: bot prompts see human chat bodies, only the speaker
// names are seat labels), so when the link carries any bot thought or chat the sheet says so (share.quoteNote,
// w5-r3-design-pre §7.1) and shows those texts verbatim from the record — every one of them, a superset of a trimmed
// link — in a 160 px scroll box that the keyboard can reach (tabIndex 0, named by the bots line), in the table's
// language (lang = record.lang). Plain text only.
import type { HandRecordV1 } from '@checky/engine/record';
import type { ShareEncodeResult } from '@/share';
import { countKey } from '../i18n/plural';
import { useI18n } from '../i18n/useT';
import { formatInt } from '../table/format';

function BotTexts({ record, label }: { record: HandRecordV1; label: string }) {
  const { t } = useI18n();
  const thoughts = record.botReveals
    .flatMap((r) => r.decisions.filter((d) => d.thought !== '').map((d) => ({ key: `${r.seat}:${d.actionIndex}`, at: d.actionIndex, name: r.name, text: d.thought })))
    .sort((a, b) => a.at - b.at);
  const nameOf = (seat: number) => record.seats.find((s) => s.seat === seat)?.name ?? record.botReveals.find((r) => r.seat === seat)?.name ?? '';
  const line = (name: string, text: string) => (
    <>
      <span className="font-medium text-foreground">{name}</span>
      {`: ${text}`}
    </>
  );
  return (
    <div tabIndex={0} aria-label={label} lang={record.lang} className="max-h-40 overflow-y-auto rounded-sm border border-border p-2 text-small" data-testid="SH-01.botText">
      {thoughts.length > 0 ? (
        <>
          <p className="label-caps text-micro text-muted-foreground">{t('chat.thoughtsTab')}</p>
          <ul className="mb-2 flex flex-col gap-1">
            {thoughts.map((x) => (
              <li key={x.key} className="break-words whitespace-pre-wrap text-muted-foreground">
                {line(x.name, x.text)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {record.botChat.length > 0 ? (
        <>
          <p className="label-caps text-micro text-muted-foreground">{t('chat.tab')}</p>
          <ul className="flex flex-col gap-1">
            {record.botChat.map((c, k) => (
              <li key={k} className="break-words whitespace-pre-wrap text-muted-foreground">
                {line(nameOf(c.seat), c.text)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

export function ShareContentsSummary({ record, contents }: { record: HandRecordV1; contents: ShareEncodeResult['contents'] }) {
  const { t, lang } = useI18n();
  const bots = t(countKey(lang, 'share.inc.bots', contents.botCount), { n: formatInt(contents.botCount, lang) });
  const botText = contents.thoughts + contents.botChat > 0;
  return (
    <div className="flex flex-col gap-4 text-small" data-testid="SH-01.contents">
      <section className="flex flex-col gap-1">
        <h3 className="font-semibold">{t('share.includes')}</h3>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
          {contents.heroCards ? <li>{t('share.inc.cards')}</li> : null}
          <li>{t('share.inc.actions')}</li>
          {contents.botCount > 0 ? <li data-testid="SH-01.bots">{bots}</li> : null}
        </ul>
        {botText ? (
          <>
            <p className="text-muted-foreground" data-testid="SH-01.quoteNote">
              {t('share.quoteNote')}
            </p>
            <BotTexts record={record} label={bots} />
          </>
        ) : null}
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="font-semibold">{t('share.excludes')}</h3>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
          {contents.anonymizedHumans > 0 ? <li data-testid="SH-01.names">{t('share.exc.names', { n: formatInt(contents.anonymizedHumans, lang) })}</li> : null}
          {record.me.seat !== null ? <li>{t('share.exc.you')}</li> : null}
          <li>{t('share.exc.hidden')}</li>
          <li>{t('share.exc.chat')}</li>
        </ul>
      </section>
      <p className="text-muted-foreground">{t('share.where')}</p>
    </div>
  );
}
