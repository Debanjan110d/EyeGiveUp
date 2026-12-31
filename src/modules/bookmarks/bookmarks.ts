import { db } from '../offline-storage/db';
import type { BookmarkRecord, ReadingPosition } from '../types';

export async function createBookmark(
  documentId: string,
  position: ReadingPosition,
  excerpt: string,
  title?: string,
  note = '',
): Promise<BookmarkRecord> {
  const id =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `bm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const cleanExcerpt = excerpt.replace(/\s+/g, ' ').trim().slice(0, 180);
  const record: BookmarkRecord = {
    id,
    documentId,
    title: title?.trim() || `Page ${position.pageIndex + 1}, Para ${position.paragraphIndex + 1}`,
    position: { ...position, updatedAt: Date.now() },
    excerpt: cleanExcerpt,
    note: note.trim(),
    createdAt: Date.now(),
  };

  await db.bookmarks.put(record);
  return record;
}

export async function listBookmarks(documentId?: string): Promise<BookmarkRecord[]> {
  if (documentId) {
    const rows = await db.bookmarks.where('documentId').equals(documentId).toArray();
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  }
  return db.bookmarks.orderBy('createdAt').reverse().toArray();
}

export async function updateBookmark(
  id: string,
  changes: Partial<Pick<BookmarkRecord, 'title' | 'note'>>,
): Promise<void> {
  await db.bookmarks.update(id, changes);
}

export async function deleteBookmark(id: string): Promise<void> {
  await db.bookmarks.delete(id);
}
