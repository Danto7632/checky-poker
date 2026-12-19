// SH-01 share sheet (ui-spec SH-01, SS25, US38, FS-END-6 · FS-HIS-6). The link is the hand: encodeShare(record,
// {origin}) builds it in this browser and nothing is uploaded; the screen never assembles a URL itself.
// States: encoding (<= 200 ms) -> the buttons show loading · trimmed thoughts / bot chat -> info line · overLimit ->
//   warn E-SHR-TOO-LONG (the link is still made, SS25 rule 7) · encodeShare throws E-SHR-UNSUPPORTED (no
//   CompressionStream('deflate-raw'), or a shared record — whose entry buttons are hidden anyway, M17S-19) -> critical
//   inline share.err.unsupported and both buttons disabled · copied -> "Copied" for 2 s (M-COPY).
// Copy failure (E-UI-CLIPBOARD) -> the toast and the link field selected, so the user can copy it by hand — the toast
// has no action, which is also the table's toast rule when the sheet was opened from a result panel (R0-L18).
// origin = window.location.origin (D-43-10): the link opens on the deployment or preview it was made on.
// The sheet itself is the shared ui/Sheet: modal, focus trapped, focus back to the opener when it closes.
import { useEffect, useRef, useState } from 'react';
import type { HandRecordV1 } from '@checky/engine/record';
import { encodeShare, type ShareEncodeResult } from '@/share';
import { useT } from '../i18n/useT';
import { COPIED_MS, copyText } from '../room/copy';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { showToast } from '../ui/Toast';
import { ShareContentsSummary } from './ShareContentsSummary';

export interface ShareSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: HandRecordV1 | null;
}

type Encoded = { status: 'encoding' } | { status: 'ready'; result: ShareEncodeResult } | { status: 'unsupported' };

export function ShareSheet({ open, onOpenChange, record }: ShareSheetProps) {
  const t = useT();
  const [encoded, setEncoded] = useState<Encoded>({ status: 'encoding' });
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || record === null) return undefined;
    let live = true;
    setEncoded({ status: 'encoding' });
    encodeShare(record, { origin: window.location.origin }).then(
      (result) => live && setEncoded({ status: 'ready', result }),
      // E-SHR-UNSUPPORTED is the only refusal in the contract; anything else also leaves no link to offer.
      () => live && setEncoded({ status: 'unsupported' }),
    );
    return () => {
      live = false;
    };
  }, [open, record]);

  useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);

  const url = encoded.status === 'ready' ? encoded.result.url : '';
  const blocked = encoded.status !== 'ready';
  const copy = () =>
    void copyText(url).then((ok) => {
      if (ok) return setCopied(true);
      showToast(t('err.E-UI-CLIPBOARD'));
      field.current?.focus();
      field.current?.select();
    });
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const nativeShare = () => {
    // A dismissed share sheet rejects with AbortError: nothing to say.
    navigator.share({ url }).catch(() => undefined);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('share.title')} closeLabel={t('common.close')} testId="SH-01.sheet">
      <div className="flex flex-col gap-4">
        {encoded.status === 'unsupported' ? (
          <Banner tone="critical" testId="SH-01.unsupported">
            {t('share.err.unsupported')}
          </Banner>
        ) : null}
        {encoded.status === 'ready' && record !== null ? (
          <>
            {encoded.result.trimmed !== 'none' ? (
              <Banner tone="info" testId="SH-01.trimmed">
                {t(encoded.result.trimmed === 'thoughts' ? 'share.trimmed' : 'share.trimmedChat')}
              </Banner>
            ) : null}
            {encoded.result.overLimit ? (
              <Banner tone="warn" testId="SH-01.long">
                {t('err.E-SHR-TOO-LONG')}
              </Banner>
            ) : null}
            <ShareContentsSummary record={record} contents={encoded.result.contents} />
          </>
        ) : null}
        <input
          ref={field}
          readOnly
          value={url}
          aria-label={t('share.copy')}
          onFocus={(e) => e.currentTarget.select()}
          className="num min-h-11 w-full rounded-md border border-border-strong bg-input px-3 text-small text-foreground"
          data-testid="SH-01.link"
        />
        <div className="flex flex-col gap-2 md:flex-row">
          <Button variant="primary" onClick={copy} disabled={blocked && encoded.status !== 'encoding'} loading={encoded.status === 'encoding'} data-testid="SH-01.copyLink">
            {t(copied ? 'invite.copied' : 'share.copy')}
          </Button>
          {canNativeShare ? (
            <Button onClick={nativeShare} disabled={blocked && encoded.status !== 'encoding'} loading={encoded.status === 'encoding'} data-testid="SH-01.native">
              {t('share.native')}
            </Button>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}
