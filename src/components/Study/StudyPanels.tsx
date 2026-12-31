import { useState } from 'react';
import { Bookmark, BookmarkPlus, Clock, Play, Trash2 } from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import { formatDuration } from '../../modules/reading-engine/readingEngine';
import { formatRelativeDate } from '../../modules/accessibility/helpers';

export function BookmarksView() {
  const bookmarks = useAppStore((s) => s.bookmarks);
  const documents = useAppStore((s) => s.documents);
  const activeDocument = useAppStore((s) => s.activeDocument);
  const addBookmarkHere = useAppStore((s) => s.addBookmarkHere);
  const editBookmark = useAppStore((s) => s.editBookmark);
  const removeBookmark = useAppStore((s) => s.removeBookmark);
  const jumpToBookmark = useAppStore((s) => s.jumpToBookmark);

  const [noteInput, setNoteInput] = useState('');
  const docTitleById = new Map(documents.map((d) => [d.id, d.title]));

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--border)' }}>
          <div>
            <p className="font-mono-tech mb-1 text-[11px] tracking-widest uppercase" style={{ color: 'var(--accent)' }}>
              Study Markers
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">Bookmarks</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Create bookmarks manually or say &ldquo;Bookmark this&rdquo; while listening.
            </p>
          </div>
          {activeDocument && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Optional note…"
                aria-label="Optional bookmark note"
                className="h-10 border px-3 text-xs"
                style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 4 }}
              />
              <button
                type="button"
                className="brutal-btn brutal-btn-accent h-10 px-3.5 text-xs"
                onClick={() => {
                  void addBookmarkHere(undefined, noteInput);
                  setNoteInput('');
                }}
              >
                <BookmarkPlus size={15} />
                <span>Bookmark Here</span>
              </button>
            </div>
          )}
        </div>

        {bookmarks.length === 0 ? (
          <div className="border border-dashed p-12 text-center" style={{ borderColor: 'var(--border-strong)', background: 'var(--surface)' }}>
            <Bookmark size={24} className="mx-auto mb-2" style={{ color: 'var(--text-muted)' }} />
            <p className="text-sm font-medium">No bookmarks saved yet</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Open a PDF and press B, click Bookmark Here, or say &ldquo;Bookmark this&rdquo;.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {bookmarks.map((bm) => (
              <div
                key={bm.id}
                className="flex flex-col justify-between gap-3 border p-4 sm:flex-row sm:items-start"
                style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tech text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                      P{bm.position.pageIndex + 1} • ¶{bm.position.paragraphIndex + 1}
                    </span>
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {docTitleById.get(bm.documentId) ?? 'PDF'}
                    </span>
                    <span className="font-mono-tech text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatRelativeDate(bm.createdAt)}
                    </span>
                  </div>
                  <input
                    type="text"
                    defaultValue={bm.title}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== bm.title) {
                        void editBookmark(bm.id, { title: e.target.value.trim() });
                      }
                    }}
                    aria-label="Bookmark title"
                    className="w-full bg-transparent text-sm font-semibold focus:outline-none"
                    style={{ color: 'var(--text)' }}
                  />
                  {bm.excerpt && (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      &ldquo;{bm.excerpt}&rdquo;
                    </p>
                  )}
                  {bm.note && (
                    <p className="font-mono-tech text-xs" style={{ color: 'var(--warning)' }}>
                      Note: {bm.note}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="brutal-btn brutal-btn-accent h-9 px-3 text-xs"
                    onClick={() => void jumpToBookmark(bm)}
                  >
                    <Play size={13} /> Jump
                  </button>
                  <button
                    type="button"
                    className="brutal-btn h-9 w-9 p-0"
                    aria-label="Delete bookmark"
                    onClick={() => void removeBookmark(bm.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function HistoryView() {
  const history = useAppStore((s) => s.history);
  const documents = useAppStore((s) => s.documents);
  const openDocument = useAppStore((s) => s.openDocument);
  const clearHistory = useAppStore((s) => s.clearHistory);

  const docById = new Map(documents.map((d) => [d.id, d]));
  const totalMs = history.reduce((sum, s) => sum + s.durationMs, 0);
  const totalWords = history.reduce((sum, s) => sum + s.wordsReadEstimate, 0);

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--border)' }}>
          <div>
            <p className="font-mono-tech mb-1 text-[11px] tracking-widest uppercase" style={{ color: 'var(--accent)' }}>
              Local Study Log
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">Reading History</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Recorded locally on this device. Brief pauses under 5 minutes are merged into one session.
            </p>
          </div>
          {history.length > 0 && (
            <button type="button" className="brutal-btn h-9 px-3 text-xs" onClick={() => void clearHistory()}>
              <Trash2 size={13} /> Clear History
            </button>
          )}
        </div>

        {/* Real measured session totals */}
        {history.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <p className="font-mono-tech text-[10px] tracking-wider uppercase" style={{ color: 'var(--text-muted)' }}>
                Recorded Sessions
              </p>
              <p className="font-mono-tech mt-1 text-xl font-semibold">{history.length}</p>
            </div>
            <div className="border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <p className="font-mono-tech text-[10px] tracking-wider uppercase" style={{ color: 'var(--text-muted)' }}>
                Total Listening Time
              </p>
              <p className="font-mono-tech mt-1 text-xl font-semibold" style={{ color: 'var(--accent)' }}>
                {formatDuration(totalMs / 1000)}
              </p>
            </div>
            <div className="border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <p className="font-mono-tech text-[10px] tracking-wider uppercase" style={{ color: 'var(--text-muted)' }}>
                Estimated Words Read
              </p>
              <p className="font-mono-tech mt-1 text-xl font-semibold">{totalWords.toLocaleString()}</p>
            </div>
          </div>
        )}

        {history.length === 0 ? (
          <div className="border border-dashed p-12 text-center" style={{ borderColor: 'var(--border-strong)', background: 'var(--surface)' }}>
            <Clock size={24} className="mx-auto mb-2" style={{ color: 'var(--text-muted)' }} />
            <p className="text-sm font-medium">No reading sessions recorded yet</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Start listening to a PDF and your session duration will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y border" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
            {history.map((sess) => {
              const doc = docById.get(sess.documentId);
              return (
                <div
                  key={sess.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{doc?.title ?? 'Removed document'}</p>
                    <p className="font-mono-tech mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {new Date(sess.startedAt).toLocaleString()} • Pages {sess.startPageIndex + 1}–{sess.endPageIndex + 1} •{' '}
                      {formatDuration(sess.durationMs / 1000)}
                    </p>
                  </div>
                  {doc && (
                    <button
                      type="button"
                      className="brutal-btn h-8 px-3 text-xs"
                      onClick={() => void openDocument(doc.id, { autoJumpPage: sess.endPageIndex })}
                    >
                      Open P{sess.endPageIndex + 1}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
