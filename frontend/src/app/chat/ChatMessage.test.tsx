// System lines in the viewer's language from ChatLine.sys (AC-9, M3A-18 / D-B6); text as the fallback.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatLine } from '@checky/engine/protocol';
import { renderI18n } from '../testing/render';
import { ChatMessage } from './ChatMessage';

afterEach(cleanup);

const sysLine = (code: 'joined' | 'left' | 'removed' | null, text = 'Mina joined'): ChatLine => ({ id: 's', seat: null, name: '', kind: 'system', text, sys: code === null ? null : { code, name: 'Mina' }, handId: null, atMs: 1 });

describe('ChatMessage', () => {
  it.each([
    ['joined', 'Mina joined', 'Minaが参加しました'],
    ['left', 'Mina left', 'Minaが退出しました'],
    ['removed', 'Mina was removed by the host', 'Minaはホストにより退出しました'],
  ] as const)('sys %s: en "%s" / ja "%s" from the code, whatever the host-side text says', (code, enText, jaText) => {
    renderI18n(<div><ChatMessage line={sysLine(code, 'IGNORED fallback')} muted={false} /></div>);
    expect(document.body.textContent).toBe(enText);
    cleanup();
    renderI18n(<div><ChatMessage line={sysLine(code, 'IGNORED fallback')} muted={false} /></div>, 'ja');
    expect(document.body.textContent).toBe(jaText);
  });

  it('no sys code: the text as it came', () => {
    renderI18n(<div><ChatMessage line={sysLine(null, 'Rex left')} muted={false} /></div>, 'ja');
    expect(document.body.textContent).toBe('Rex left');
  });
});
