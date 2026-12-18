// A-APP-BOOT: secret fragments move to sessionStorage and leave the address bar before React; other fragments stay.
// Also asserts that main.tsx imports the boot module first (ES module evaluation order is the guarantee), and that
// the app shell needs no inline style or script (review m8).
import { describe, expect, it, vi } from 'vitest';
import mainSource from '../../main.tsx?raw';
import { readRepoFile } from '../testing/node-fs';
import { BOOT_KEY, captureBootDestination, REPLAY_KEY, type BootEnv } from './boot';

function env(pathname: string, hash: string) {
  const store = new Map<string, string>();
  const replaceState = vi.fn();
  const e: BootEnv = {
    location: { pathname, hash },
    history: { replaceState },
    sessionStorage: { setItem: (k: string, v: string) => void store.set(k, v) },
  };
  return { e, store, replaceState };
}

describe('captureBootDestination (4 paths)', () => {
  it('/join#CODE -> cp.boot.v1 {route, secret}, hash removed, path kept', () => {
    const { e, store, replaceState } = env('/join', '#K7Q2MA9XPB');
    expect(captureBootDestination(e)).toEqual({ route: '/join', secret: 'K7Q2MA9XPB' });
    expect(JSON.parse(store.get(BOOT_KEY) ?? 'null')).toEqual({ route: '/join', secret: 'K7Q2MA9XPB' });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/join');
  });

  it('/replay#1.payload -> cp.replay.v1, hash removed', () => {
    const { e, store, replaceState } = env('/replay', '#1.eNqrVkrOz0');
    expect(captureBootDestination(e)).toEqual({ route: '/replay', secret: '1.eNqrVkrOz0' });
    expect(store.get(REPLAY_KEY)).toBe('1.eNqrVkrOz0');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/replay');
  });

  it.each([
    ['/history', '#h=abc123'],
    ['/settings', '#keys'],
  ])('%s%s is not secret: nothing stored, hash kept', (path, hash) => {
    const { e, store, replaceState } = env(path, hash);
    expect(captureBootDestination(e)).toEqual({ route: path, secret: null });
    expect(store.size).toBe(0);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('keeps the secret in memory and still strips the hash when sessionStorage throws', () => {
    const replaceState = vi.fn();
    const e: BootEnv = {
      location: { pathname: '/join', hash: '#ABCDE23456' },
      history: { replaceState },
      sessionStorage: {
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      },
    };
    expect(captureBootDestination(e)).toEqual({ route: '/join', secret: 'ABCDE23456' });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/join');
  });

  it('/join without a fragment changes nothing', () => {
    const { e, store, replaceState } = env('/join', '');
    expect(captureBootDestination(e)).toEqual({ route: '/join', secret: null });
    expect(store.size).toBe(0);
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe('main.tsx', () => {
  it('imports the boot module before anything else', () => {
    const firstImport = mainSource.split('\n').find((line: string) => line.startsWith('import '));
    expect(firstImport).toBe("import './app/shell/boot.ts';");
  });
});

describe('app.html (CSP, ADR-0014)', () => {
  it('has no inline <style> or style="" (works without style-src \'unsafe-inline\'); the fallback rule is in theme.css', () => {
    const html = readRepoFile('frontend/app.html').replace(/<!--[\s\S]*?-->/g, '');
    expect(html).not.toMatch(/<style\b/i);
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)[^>]*>/i); // and no inline script
    expect(html).toContain('class="cp-boot-fallback"');
    expect(readRepoFile('frontend/src/styles/theme.css')).toMatch(/\.cp-boot-fallback \{[^}]*animation: cp-boot-show 0s linear 5s forwards;/);
  });

  // O-R1-14 (w5-r2-design-pre section 6.1): a sentence that stays true whenever it shows — "starting", then what to do.
  it('the static boot notice reads the w5-r2-design-pre 6.1 copy in en and ja (threshold 5 s above)', () => {
    const html = readRepoFile('frontend/app.html');
    const text = (lang: string) => {
      const section = new RegExp(`<section lang="${lang}">([\\s\\S]*?)</section>`).exec(html)?.[1] ?? '';
      return [...section.matchAll(/<(h1|p|a)[^>]*>([^<]+)</g)].map((m) => m[2]!.trim());
    };
    expect(text('en')).toEqual([
      'Checky Poker is starting…',
      "If it doesn't open, check your internet connection and reload. If it still doesn't open, your browser may be out of date or blocking scripts — update it or try another browser.",
      'Reload',
    ]);
    expect(text('ja')).toEqual([
      'チェッキーポーカーを起動しています…',
      '開かない場合は、インターネット接続を確認して再読み込みしてください。それでも開かない場合は、ブラウザが古いか、スクリプトがブロックされている可能性があります。更新するか、別のブラウザで試してください。',
      '再読み込み',
    ]);
  });
});
