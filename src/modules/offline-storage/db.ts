import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type BookmarkRecord,
  type DiagnosticLogRecord,
  type DocumentBlobRecord,
  type DocumentPageRecord,
  type DocumentRecord,
  type ModelPackRecord,
  type ReadingPosition,
  type ReadingSessionRecord,
} from '../types';

export interface SettingRow {
  key: string;
  value: unknown;
}

export class EyeGiveUpDatabase extends Dexie {
  documents!: Table<DocumentRecord, string>;
  documentBlobs!: Table<DocumentBlobRecord, string>;
  documentPages!: Table<DocumentPageRecord, string>;
  readingPositions!: Table<ReadingPosition, string>;
  bookmarks!: Table<BookmarkRecord, string>;
  readingSessions!: Table<ReadingSessionRecord, string>;
  settings!: Table<SettingRow, string>;
  modelPacks!: Table<ModelPackRecord, string>;
  diagnosticLogs!: Table<DiagnosticLogRecord, number>;

  constructor(name = 'eyegiveup-db') {
    super(name);
    this.version(1).stores({
      documents: 'id, title, lastOpenedAt, importedAt, fingerprint, collection',
      documentBlobs: 'documentId',
      documentPages: 'id, documentId, pageIndex, extractionStatus',
      readingPositions: 'documentId, updatedAt',
      bookmarks: 'id, documentId, createdAt',
      readingSessions: 'id, documentId, startedAt',
      settings: 'key',
      modelPacks: 'id, language, type, status',
      diagnosticLogs: '++id, level, scope, timestamp',
    });
  }
}

export const db = new EyeGiveUpDatabase();

export async function loadAllSettings(database: EyeGiveUpDatabase = db): Promise<AppSettings> {
  try {
    const rows = await database.settings.toArray();
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (row.key in DEFAULT_SETTINGS) {
        merged[row.key] = row.value;
      }
    }
    return merged as unknown as AppSettings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K],
  database: EyeGiveUpDatabase = db,
): Promise<void> {
  await database.settings.put({ key, value });
}

export async function saveSettingsBatch(
  partial: Partial<AppSettings>,
  database: EyeGiveUpDatabase = db,
): Promise<void> {
  const entries = Object.entries(partial).map(([key, value]) => ({ key, value }));
  if (entries.length > 0) {
    await database.settings.bulkPut(entries);
  }
}

export interface StorageStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
}

export async function requestPersistentStorage(): Promise<StorageStatus> {
  const supported = typeof navigator !== 'undefined' && !!navigator.storage;
  if (!supported) {
    return { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 };
  }
  let persisted = false;
  try {
    if (navigator.storage.persisted) {
      persisted = await navigator.storage.persisted();
    }
    if (!persisted && navigator.storage.persist) {
      persisted = await navigator.storage.persist();
    }
  } catch {
    persisted = false;
  }
  let usageBytes = 0;
  let quotaBytes = 0;
  try {
    if (navigator.storage.estimate) {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage ?? 0;
      quotaBytes = estimate.quota ?? 0;
    }
  } catch {
    // Ignore estimate failure on restricted browsers
  }
  return { supported: true, persisted, usageBytes, quotaBytes };
}

export async function getStorageStatus(): Promise<StorageStatus> {
  const supported = typeof navigator !== 'undefined' && !!navigator.storage;
  if (!supported) {
    return { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 };
  }
  let persisted = false;
  let usageBytes = 0;
  let quotaBytes = 0;
  try {
    if (navigator.storage.persisted) persisted = await navigator.storage.persisted();
    if (navigator.storage.estimate) {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage ?? 0;
      quotaBytes = estimate.quota ?? 0;
    }
  } catch {
    // ignore
  }
  return { supported: true, persisted, usageBytes, quotaBytes };
}

export async function deleteDocumentCascade(
  documentId: string,
  options: { keepProgress?: boolean } = {},
  database: EyeGiveUpDatabase = db,
): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.documents,
      database.documentBlobs,
      database.documentPages,
      database.readingPositions,
      database.bookmarks,
      database.readingSessions,
    ],
    async () => {
      await database.documents.delete(documentId);
      await database.documentBlobs.delete(documentId);
      await database.documentPages.where('documentId').equals(documentId).delete();
      if (!options.keepProgress) {
        await database.readingPositions.delete(documentId);
        await database.bookmarks.where('documentId').equals(documentId).delete();
        await database.readingSessions.where('documentId').equals(documentId).delete();
      }
    },
  );
}
