import { db } from '../offline-storage/db';

export const MAX_GUEST_USES = 2;
const LS_KEY = 'eyegiveup-guest-uses-v1';
const DB_KEY = 'guest_uses_count';

export interface GuestTrialState {
  used: number;
  max: number;
  remaining: number;
  exhausted: boolean;
}

function readLocalCount(): number {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return 0;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeLocalCount(count: number): void {
  try {
    localStorage.setItem(LS_KEY, String(count));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Reads guest trial usage from both localStorage and IndexedDB, taking the max
 * so clearing just one store or reloading the page does not accidentally reset the count.
 */
export async function loadGuestTrialState(): Promise<GuestTrialState> {
  const localVal = readLocalCount();
  let dbVal = 0;
  try {
    const row = await db.settings.get(DB_KEY);
    if (row && typeof row.value === 'number' && Number.isFinite(row.value) && row.value >= 0) {
      dbVal = Math.floor(row.value);
    }
  } catch {
    // ignore
  }
  const used = Math.min(MAX_GUEST_USES, Math.max(localVal, dbVal));
  if (used > localVal) writeLocalCount(used);
  return {
    used,
    max: MAX_GUEST_USES,
    remaining: Math.max(0, MAX_GUEST_USES - used),
    exhausted: used >= MAX_GUEST_USES,
  };
}

/**
 * Increments the guest trial usage count by 1 (capped at MAX_GUEST_USES) and returns the new state.
 */
export async function incrementGuestTrialUse(): Promise<GuestTrialState> {
  const current = await loadGuestTrialState();
  const next = Math.min(MAX_GUEST_USES, current.used + 1);
  writeLocalCount(next);
  try {
    await db.settings.put({ key: DB_KEY, value: next });
  } catch {
    // ignore
  }
  return {
    used: next,
    max: MAX_GUEST_USES,
    remaining: Math.max(0, MAX_GUEST_USES - next),
    exhausted: next >= MAX_GUEST_USES,
  };
}

/** Used in automated tests only to verify state transitions cleanly. */
export function buildTrialState(used: number, max = MAX_GUEST_USES): GuestTrialState {
  const clamped = Math.max(0, Math.min(max, Math.floor(used)));
  return {
    used: clamped,
    max,
    remaining: Math.max(0, max - clamped),
    exhausted: clamped >= max,
  };
}
