import type { BookmarkRecord, ReadingPosition, ReadingSessionRecord } from '../types';

export interface SyncEnvelope {
  deviceId: string;
  updatedAt: number;
  positions: ReadingPosition[];
  bookmarks: BookmarkRecord[];
  sessions: ReadingSessionRecord[];
}

export interface SyncStatus {
  configured: boolean;
  mode: 'local-only' | 'self-hosted';
  lastSyncedAt?: number;
  endpoint?: string;
  message: string;
}

/**
 * Stage 3 synchronization adapter interface.
 * Keeps cross-device sync decoupled so a user-controlled, self-hosted encrypted server
 * (or local-network daemon) can be connected without changing core app modules.
 */
export interface SyncAdapter {
  getStatus(): SyncStatus;
  healthCheck(): Promise<{ ok: boolean; message: string }>;
  push(envelope: SyncEnvelope): Promise<{ accepted: number }>;
  pull(sinceTimestamp: number): Promise<SyncEnvelope>;
}

/** Default Stage 1 adapter: explicitly local-only, never makes network requests. */
export class LocalOnlySyncAdapter implements SyncAdapter {
  getStatus(): SyncStatus {
    return {
      configured: false,
      mode: 'local-only',
      message: 'Local-only storage active. Use Backup Export/Import to move progress between devices.',
    };
  }

  async healthCheck(): Promise<{ ok: boolean; message: string }> {
    return { ok: false, message: 'No self-hosted sync server is configured.' };
  }

  async push(_envelope: SyncEnvelope): Promise<{ accepted: number }> {
    throw new Error('Sync is not configured. Export a portable backup or configure a self-hosted server.');
  }

  async pull(_sinceTimestamp: number): Promise<SyncEnvelope> {
    throw new Error('Sync is not configured. Export a portable backup or configure a self-hosted server.');
  }
}

/** Deterministic last-write-wins merge for reading positions (no duplicate entries). */
export function mergePositions(
  local: ReadingPosition[],
  remote: ReadingPosition[],
): ReadingPosition[] {
  const map = new Map<string, ReadingPosition>();
  for (const pos of local) {
    map.set(pos.documentId, pos);
  }
  for (const pos of remote) {
    const existing = map.get(pos.documentId);
    if (!existing || pos.updatedAt > existing.updatedAt) {
      map.set(pos.documentId, pos);
    }
  }
  return Array.from(map.values());
}

export function getOrCreateDeviceId(): string {
  const KEY = 'eyegiveup-device-id';
  try {
    const existing = localStorage.getItem(KEY);
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(KEY, generated);
    return generated;
  } catch {
    return `dev-ephemeral`;
  }
}
