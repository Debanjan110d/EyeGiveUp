import { describe, expect, it, beforeEach } from 'vitest';
import {
  buildTrialState,
  incrementGuestTrialUse,
  loadGuestTrialState,
  MAX_GUEST_USES,
} from '../src/modules/auth/guestLimit';
import { db } from '../src/modules/offline-storage/db';

describe('guestLimit (2-use free trial gate)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.settings.delete('guest_uses_count');
  });

  it('starts at 0 used and locks after MAX_GUEST_USES (2)', async () => {
    expect(MAX_GUEST_USES).toBe(2);

    const initial = await loadGuestTrialState();
    expect(initial).toEqual({ used: 0, max: 2, remaining: 2, exhausted: false });

    const first = await incrementGuestTrialUse();
    expect(first).toEqual({ used: 1, max: 2, remaining: 1, exhausted: false });

    const second = await incrementGuestTrialUse();
    expect(second).toEqual({ used: 2, max: 2, remaining: 0, exhausted: true });

    // Stays capped at 2
    const third = await incrementGuestTrialUse();
    expect(third).toEqual({ used: 2, max: 2, remaining: 0, exhausted: true });
  });

  it('persists count even if only localStorage or only IndexedDB retains it', async () => {
    await incrementGuestTrialUse();
    await incrementGuestTrialUse();

    // Simulate clearing localStorage alone
    localStorage.clear();
    const afterLsClear = await loadGuestTrialState();
    expect(afterLsClear.exhausted).toBe(true);
    expect(afterLsClear.used).toBe(2);

    expect(buildTrialState(5, 2).remaining).toBe(0);
  });
});
