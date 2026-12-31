import { describe, expect, it } from 'vitest';
import { EyeGiveUpDatabase } from '../src/modules/offline-storage/db';
import { exportBackup, importBackup, validateBackupPayload } from '../src/modules/offline-storage/backup';
import type { DocumentRecord, ReadingPosition } from '../src/modules/types';

describe('offline-storage backup export/import', () => {
  it('round-trips documents, positions, bookmarks, and settings cleanly', async () => {
    const srcDb = new EyeGiveUpDatabase(`test-src-${Date.now()}`);
    const dstDb = new EyeGiveUpDatabase(`test-dst-${Date.now()}`);

    const doc: DocumentRecord = {
      id: 'd1',
      title: 'Operating Systems',
      fileName: 'os.pdf',
      fileSize: 1024000,
      pageCount: 120,
      fingerprint: 'abc123',
      importedAt: 1000,
      lastOpenedAt: 2000,
      collection: 'CS',
      estimatedWords: 45000,
      progressRatio: 0.4,
      lastPageIndex: 47,
      scannedPageCount: 0,
      extractionComplete: false,
    };

    const pos: ReadingPosition = {
      documentId: 'd1',
      pageIndex: 47,
      paragraphIndex: 2,
      sentenceIndex: 1,
      wordIndex: 8,
      characterOffset: 120,
      blockId: 'p47-b2',
      textHash: 'deadbeef',
      precision: 'word-boundary',
      lastWord: 'scheduler',
      updatedAt: 5000,
    };

    await srcDb.documents.put(doc);
    await srcDb.readingPositions.put(pos);
    await srcDb.bookmarks.put({
      id: 'bm1',
      documentId: 'd1',
      title: 'Key theorem',
      position: pos,
      excerpt: 'Deadlock requires four Coffman conditions.',
      note: 'Exam topic',
      createdAt: 5000,
    });
    await srcDb.settings.put({ key: 'speechRate', value: 1.5 });

    const payload = await exportBackup({ includeSettings: true, includeHistory: true }, srcDb);
    const result = await importBackup(payload, dstDb);

    expect(result.documentsRestored).toBe(1);
    expect(result.positionsRestored).toBe(1);
    expect(result.bookmarksRestored).toBe(1);
    expect(result.settingsRestored).toBe(true);

    const restoredPos = await dstDb.readingPositions.get('d1');
    expect(restoredPos?.lastWord).toBe('scheduler');
    expect(restoredPos?.pageIndex).toBe(47);

    await srcDb.delete();
    await dstDb.delete();
  });

  it('rejects malformed or wrong-app backup files', () => {
    expect(() => validateBackupPayload(null)).toThrow(/JSON object/);
    expect(() => validateBackupPayload({ app: 'OtherApp', schemaVersion: 1 })).toThrow(/EyeGiveUp/);
    expect(() => validateBackupPayload({ app: 'EyeGiveUp', schemaVersion: 99 })).toThrow(/Unsupported/);
  });
});
