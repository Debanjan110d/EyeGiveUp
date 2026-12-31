import { db } from '../offline-storage/db';
import type { ReadingSessionRecord } from '../types';

const SESSION_MERGE_GAP_MS = 5 * 60 * 1000; // Merge pauses shorter than 5 minutes into one session

/**
 * Tracks continuous reading sessions without fragmenting repeated short pauses into separate entries.
 */
export class SessionTracker {
  private activeSession: ReadingSessionRecord | null = null;
  private activeSegmentStart = 0;

  start(documentId: string, pageIndex: number): void {
    const now = Date.now();
    if (
      this.activeSession &&
      this.activeSession.documentId === documentId &&
      now - this.activeSession.endedAt <= SESSION_MERGE_GAP_MS
    ) {
      this.activeSegmentStart = now;
      this.activeSession.endPageIndex = pageIndex;
      return;
    }

    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `sess-${now}-${Math.random().toString(36).slice(2, 8)}`;

    this.activeSession = {
      id,
      documentId,
      startedAt: now,
      endedAt: now,
      durationMs: 0,
      startPageIndex: pageIndex,
      endPageIndex: pageIndex,
      wordsReadEstimate: 0,
    };
    this.activeSegmentStart = now;
  }

  recordProgress(pageIndex: number, wordsDelta = 0): void {
    if (!this.activeSession) return;
    const now = Date.now();
    if (this.activeSegmentStart > 0) {
      this.activeSession.durationMs += Math.max(0, now - this.activeSegmentStart);
      this.activeSegmentStart = now;
    }
    this.activeSession.endedAt = now;
    this.activeSession.endPageIndex = pageIndex;
    this.activeSession.wordsReadEstimate += Math.max(0, wordsDelta);
  }

  async pauseAndSave(): Promise<void> {
    if (!this.activeSession) return;
    const now = Date.now();
    if (this.activeSegmentStart > 0) {
      this.activeSession.durationMs += Math.max(0, now - this.activeSegmentStart);
      this.activeSegmentStart = 0;
    }
    this.activeSession.endedAt = now;
    if (this.activeSession.durationMs >= 2000) {
      await db.readingSessions.put({ ...this.activeSession });
    }
  }

  async end(): Promise<void> {
    await this.pauseAndSave();
    this.activeSession = null;
    this.activeSegmentStart = 0;
  }
}

export async function listReadingHistory(limit = 50): Promise<ReadingSessionRecord[]> {
  return db.readingSessions.orderBy('startedAt').reverse().limit(limit).toArray();
}

export async function clearReadingHistory(): Promise<void> {
  await db.readingSessions.clear();
}
