// The app shows DEFAULT_PREFERENCES until the stored values are read, so they must be what storage gives a new browser:
// otherwise the first render would show one unit or volume and the next another. The test storage must agree as well.
import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../testing/memory-storage';
import { realStorage } from '../testing/review-fixtures';
import { DEFAULT_PREFERENCES } from './preferences';

it('DEFAULT_PREFERENCES are the defaults of the real storage and of the test storage', async () => {
  const { storage } = await realStorage();
  expect(await storage.settings.get()).toMatchObject(DEFAULT_PREFERENCES);
  expect(DEFAULT_SETTINGS).toMatchObject(DEFAULT_PREFERENCES);
});
