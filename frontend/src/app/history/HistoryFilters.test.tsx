// w5-r3-design-pre §7.5: "Bots only" is not offered when the arena is off (a filter that can only be empty is a dead
// entry point, R0-L3); the other chips keep their order. Filters map to hands.list queries (filterQuery).
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderI18n } from '../testing/render';
import { filterQuery, HistoryFilters } from './HistoryFilters';

const flag = vi.hoisted(() => ({ arena: true }));
vi.mock('@/config', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/config')>();
  return {
    ...real,
    flags: {
      ...real.flags,
      get FEATURE_ARENA() {
        return flag.arena;
      },
    },
  };
});
afterEach(() => {
  cleanup();
  flag.arena = true;
});

const chips = () => screen.getAllByRole('radio').map((r) => r.textContent);

describe('V-01 filter chips', () => {
  it('arena on: All · Practice · Friends · Bots only · Shared with me · Favorites', () => {
    renderI18n(<HistoryFilters value="all" onChange={vi.fn()} />);
    expect(chips()).toEqual(['All', 'Practice', 'Friends', 'Bots only', 'Shared with me', 'Favorites']);
  });

  it('arena off: no "Bots only"', () => {
    flag.arena = false;
    renderI18n(<HistoryFilters value="all" onChange={vi.fn()} />);
    expect(chips()).toEqual(['All', 'Practice', 'Friends', 'Shared with me', 'Favorites']);
  });

  it('queries', () => {
    expect(filterQuery('all')).toEqual({});
    expect(filterQuery('fav')).toEqual({ favorite: true });
    expect(filterQuery('arena')).toEqual({ mode: 'arena' });
  });
});
