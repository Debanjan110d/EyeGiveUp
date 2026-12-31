import { db, loadAllSettings, saveSettingsBatch, type EyeGiveUpDatabase } from './db';
import type {
  AppSettings,
  BookmarkRecord,
  DocumentPageRecord,
  DocumentRecord,
  ReadingPosition,
  ReadingSessionRecord,
} from '../types';

export const BACKUP_SCHEMA_VERSION = 1;

export interface ExportBackupOptions {
  includeExtractedText?: boolean;
  includeSettings?: boolean;
  includeHistory?: boolean;
}

export interface BackupPayload {
  app: 'EyeGiveUp';
  schemaVersion: number;
  exportedAt: number;
  documents: DocumentRecord[];
  readingPositions: ReadingPosition[];
  bookmarks: BookmarkRecord[];
  readingSessions?: ReadingSessionRecord[];
  settings?: Partial<AppSettings>;
  documentPages?: DocumentPageRecord[];
}

export interface ImportBackupResult {
  documentsRestored: number;
  positionsRestored: number;
  bookmarksRestored: number;
  sessionsRestored: number;
  pagesRestored: number;
  settingsRestored: boolean;
}

export async function exportBackup(
  options: ExportBackupOptions = {},
  database: EyeGiveUpDatabase = db,
): Promise<BackupPayload> {
  const { includeExtractedText = false, includeSettings = true, includeHistory = true } = options;

  const [documents, readingPositions, bookmarks] = await Promise.all([
    database.documents.toArray(),
    database.readingPositions.toArray(),
    database.bookmarks.toArray(),
  ]);

  const payload: BackupPayload = {
    app: 'EyeGiveUp',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: Date.now(),
    documents,
    readingPositions,
    bookmarks,
  };

  if (includeHistory) {
    payload.readingSessions = await database.readingSessions.toArray();
  }
  if (includeSettings) {
    payload.settings = await loadAllSettings(database);
  }
  if (includeExtractedText) {
    payload.documentPages = await database.documentPages.toArray();
  }

  return payload;
}

export function validateBackupPayload(raw: unknown): BackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file is not a valid JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.app !== 'EyeGiveUp') {
    throw new Error('Unrecognized backup format: expected an EyeGiveUp backup file.');
  }
  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error(`Unsupported backup schema version: ${String(obj.schemaVersion)}.`);
  }
  if (!Array.isArray(obj.documents) || !Array.isArray(obj.readingPositions) || !Array.isArray(obj.bookmarks)) {
    throw new Error('Backup file is missing required documents, readingPositions, or bookmarks arrays.');
  }
  return obj as unknown as BackupPayload;
}

export async function importBackup(
  raw: unknown,
  database: EyeGiveUpDatabase = db,
): Promise<ImportBackupResult> {
  const payload = validateBackupPayload(raw);

  let documentsRestored = 0;
  let positionsRestored = 0;
  let bookmarksRestored = 0;
  let sessionsRestored = 0;
  let pagesRestored = 0;
  let settingsRestored = false;

  await database.transaction(
    'rw',
    [
      database.documents,
      database.readingPositions,
      database.bookmarks,
      database.readingSessions,
      database.documentPages,
      database.settings,
    ],
    async () => {
      for (const doc of payload.documents) {
        if (doc && typeof doc.id === 'string' && typeof doc.title === 'string') {
          await database.documents.put(doc);
          documentsRestored++;
        }
      }

      // Only overwrite reading position if backup timestamp is newer or missing locally
      for (const pos of payload.readingPositions) {
        if (!pos || typeof pos.documentId !== 'string') continue;
        const existing = await database.readingPositions.get(pos.documentId);
        if (!existing || (pos.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
          await database.readingPositions.put(pos);
          positionsRestored++;
        }
      }

      for (const bm of payload.bookmarks) {
        if (bm && typeof bm.id === 'string' && typeof bm.documentId === 'string') {
          await database.bookmarks.put(bm);
          bookmarksRestored++;
        }
      }

      if (Array.isArray(payload.readingSessions)) {
        for (const sess of payload.readingSessions) {
          if (sess && typeof sess.id === 'string' && typeof sess.documentId === 'string') {
            await database.readingSessions.put(sess);
            sessionsRestored++;
          }
        }
      }

      if (Array.isArray(payload.documentPages)) {
        for (const page of payload.documentPages) {
          if (page && typeof page.id === 'string' && typeof page.documentId === 'string') {
            await database.documentPages.put(page);
            pagesRestored++;
          }
        }
      }

      if (payload.settings && typeof payload.settings === 'object') {
        await saveSettingsBatch(payload.settings, database);
        settingsRestored = true;
      }
    },
  );

  return {
    documentsRestored,
    positionsRestored,
    bookmarksRestored,
    sessionsRestored,
    pagesRestored,
    settingsRestored,
  };
}

export function triggerBackupDownload(payload: BackupPayload): void {
  const dateStr = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `eyegiveup-backup-${dateStr}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
