import React, { useMemo, useRef, useState } from 'react';
import {
  FileText,
  FolderOpen,
  Pencil,
  Play,
  Search,
  Trash2,
  Upload,
  Check,
  X,
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import { formatFileSize, formatRelativeDate } from '../../modules/accessibility/helpers';
import { ConfirmModal } from '../Common/Common';
import type { DocumentRecord } from '../../modules/types';

export function LibraryView() {
  const documents = useAppStore((s) => s.documents);
  const activeDocument = useAppStore((s) => s.activeDocument);
  const importFiles = useAppStore((s) => s.importFiles);
  const openDocument = useAppStore((s) => s.openDocument);
  const renameDocument = useAppStore((s) => s.renameDocument);
  const setDocumentCollection = useAppStore((s) => s.setDocumentCollection);
  const removeDocument = useAppStore((s) => s.removeDocument);

  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'progress' | 'title'>('recent');
  const [collectionFilter, setCollectionFilter] = useState<string>('All');
  const [dragging, setDragging] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingCollection, setEditingCollection] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null);
  const [keepProgress, setKeepProgress] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const collections = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const d of documents) set.add(d.collection || 'General');
    return Array.from(set);
  }, [documents]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = documents.filter((d) => {
      const matchCol = collectionFilter === 'All' || (d.collection || 'General') === collectionFilter;
      const matchQ =
        !q ||
        d.title.toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q) ||
        (d.collection || '').toLowerCase().includes(q);
      return matchCol && matchQ;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'progress') return (b.progressRatio ?? 0) - (a.progressRatio ?? 0);
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      return b.lastOpenedAt - a.lastOpenedAt;
    });
  }, [documents, query, sortBy, collectionFilter]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void importFiles(e.dataTransfer.files);
    }
  };

  const startEdit = (doc: DocumentRecord) => {
    setEditingId(doc.id);
    setEditingTitle(doc.title);
    setEditingCollection(doc.collection || 'General');
  };

  const saveEdit = async () => {
    if (!editingId) return;
    await renameDocument(editingId, editingTitle);
    await setDocumentCollection(editingId, editingCollection);
    setEditingId(null);
  };

  return (
    <div
      className="flex h-full flex-col overflow-y-auto p-4 md:p-6"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className="mx-auto w-full max-w-5xl space-y-6">
        {/* Asymmetrical bold editorial hero header */}
        <div
          className="grid grid-cols-1 border-2 md:grid-cols-[1fr_auto]"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          <div className="p-5 md:p-6">
            <p className="font-mono-tech mb-2 inline-block px-2 py-0.5 text-[10px] font-semibold tracking-widest uppercase" style={{ background: 'var(--accent)', color: '#FFFFFF' }}>
              Local Document Library
            </p>
            <h1 className="text-3xl font-bold tracking-tight uppercase md:text-4xl">Your PDFs</h1>
            <p className="mt-2 max-w-xl text-sm" style={{ color: 'var(--text-secondary)' }}>
              Import textbooks, lecture notes, or research papers. Files stay inside this device&apos;s IndexedDB and are never uploaded.
            </p>
          </div>

          <div
            className="flex flex-col justify-between gap-4 border-t-2 p-5 md:w-56 md:border-t-0 md:border-l-2"
            style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
          >
            <div>
              <p className="font-mono-tech text-[10px] tracking-widest uppercase" style={{ color: 'var(--text-muted)' }}>
                Indexed Locally
              </p>
              <p className="font-heading mt-0.5 text-2xl font-bold">{documents.length} <span className="font-mono-tech text-xs font-normal" style={{ color: 'var(--text-muted)' }}>FILES</span></p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void importFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              className="brutal-btn brutal-btn-accent min-h-12 w-full px-4 py-2 text-xs"
              style={{ boxShadow: 'var(--shadow-popover)' }}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={16} />
              <span>Import PDF</span>
            </button>
          </div>
        </div>
        <div className="stripe-rule -mt-4 h-1.5 w-full" aria-hidden="true" />

        {/* Drag and drop zone */}
        {dragging && (
          <div
            className="flex items-center justify-center border-2 border-dashed p-10 text-center text-sm font-medium"
            style={{
              borderColor: 'var(--accent)',
              background: 'var(--accent-muted)',
              color: 'var(--text)',
              borderRadius: 0,
            }}
          >
            Drop PDF files here to import locally into EyeGiveUp
          </div>
        )}

        {/* Controls */}
        {documents.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, file name, or collection…"
                aria-label="Search library"
                className="w-full border py-2 pr-3 pl-9 text-sm"
                style={{
                  background: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 4,
                }}
              />
            </div>

            <div className="flex items-center gap-2">
              <FolderOpen size={15} style={{ color: 'var(--text-muted)' }} />
              <select
                value={collectionFilter}
                onChange={(e) => setCollectionFilter(e.target.value)}
                aria-label="Filter by collection"
                className="border px-2.5 py-2 text-xs"
                style={{
                  background: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 4,
                }}
              >
                {collections.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'progress' | 'title')}
              aria-label="Sort documents"
              className="border px-2.5 py-2 text-xs"
              style={{
                background: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 4,
              }}
            >
              <option value="recent">Sort: Recently opened</option>
              <option value="progress">Sort: Reading progress</option>
              <option value="title">Sort: Title A–Z</option>
            </select>
          </div>
        )}

        {/* Empty state */}
        {documents.length === 0 ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full cursor-pointer flex-col items-center justify-center border border-dashed px-6 py-16 text-center transition-colors"
            style={{
              background: 'var(--surface)',
              borderColor: 'var(--border-strong)',
              borderRadius: 0,
              boxShadow: 'var(--shadow-hard)',
            }}
          >
            <div
              className="mb-4 flex h-14 w-14 items-center justify-center border-2"
              style={{ borderColor: 'var(--accent)', background: 'var(--accent)', borderRadius: 0 }}
            >
              <FileText size={24} style={{ color: '#FFFFFF' }} />
            </div>
            <h2 className="text-base font-semibold">No PDFs imported yet</h2>
            <p className="mt-1.5 max-w-md text-sm" style={{ color: 'var(--text-secondary)' }}>
              Click here or drag and drop a PDF file to start listening offline with hands-free voice controls.
            </p>
            <span className="font-mono-tech mt-4 text-[11px] tracking-wider uppercase" style={{ color: 'var(--accent)' }}>
              100% Local • No Upload • Zero API Keys
            </span>
          </button>
        ) : filtered.length === 0 ? (
          <div className="border p-8 text-center text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
            No documents match your current search or collection filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filtered.map((doc) => {
              const isActive = activeDocument?.id === doc.id;
              const pct = Math.round((doc.progressRatio ?? 0) * 100);
              const isEditing = editingId === doc.id;

              return (
                <article
                  key={doc.id}
                  className="flex flex-col justify-between border-2 p-4 transition-colors"
                  style={{
                    background: 'var(--surface)',
                    borderColor: isActive ? 'var(--accent)' : 'var(--border)',
                    borderRadius: 0,
                    boxShadow: isActive ? 'var(--shadow-hard)' : 'none',
                  }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              className="w-full border px-2 py-1 text-sm"
                              style={{ background: 'var(--bg)', borderColor: 'var(--border-strong)', color: 'var(--text)', borderRadius: 2 }}
                              aria-label="Document title"
                            />
                            <input
                              type="text"
                              value={editingCollection}
                              onChange={(e) => setEditingCollection(e.target.value)}
                              placeholder="Collection name"
                              className="w-full border px-2 py-1 text-xs"
                              style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 2 }}
                              aria-label="Collection name"
                            />
                            <div className="flex gap-1.5">
                              <button type="button" className="brutal-btn brutal-btn-accent px-2.5 py-1 text-xs" onClick={() => void saveEdit()}>
                                <Check size={13} /> Save
                              </button>
                              <button type="button" className="brutal-btn px-2.5 py-1 text-xs" onClick={() => setEditingId(null)}>
                                <X size={13} /> Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2">
                              <span
                                className="font-mono-tech inline-block border px-1.5 py-0.5 text-[10px] tracking-wider uppercase"
                                style={{
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-muted)',
                                  borderRadius: 2,
                                }}
                              >
                                {doc.collection || 'General'}
                              </span>
                              {isActive && (
                                <span
                                  className="font-mono-tech inline-block px-1.5 py-0.5 text-[10px] tracking-wider uppercase"
                                  style={{ background: 'var(--accent)', color: 'var(--accent-ink)', borderRadius: 2 }}
                                >
                                  Active
                                </span>
                              )}
                            </div>
                            <h3 className="mt-2 truncate text-base font-semibold" title={doc.title}>
                              {doc.title}
                            </h3>
                            <p className="font-mono-tech truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                              {doc.fileName}
                            </p>
                          </>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="brutal-btn h-8 w-8 p-0"
                            aria-label={`Rename ${doc.title}`}
                            onClick={() => startEdit(doc)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="brutal-btn h-8 w-8 p-0"
                            aria-label={`Remove ${doc.title}`}
                            onClick={() => {
                              setKeepProgress(false);
                              setDeleteTarget(doc);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="font-mono-tech mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      <span>{doc.pageCount} pages</span>
                      <span>{formatFileSize(doc.fileSize)}</span>
                      <span>Page {doc.lastPageIndex + 1}</span>
                      <span style={{ color: 'var(--text-muted)' }}>{formatRelativeDate(doc.lastOpenedAt)}</span>
                    </div>

                    {/* Progress bar */}
                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span>Reading progress</span>
                        <span className="font-mono-tech" style={{ color: 'var(--text)' }}>{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden" style={{ background: 'var(--border)', borderRadius: 1 }}>
                        <div
                          className="h-full transition-all"
                          style={{ width: `${pct}%`, background: 'var(--accent)' }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-end">
                    <button
                      type="button"
                      className="brutal-btn brutal-btn-accent min-h-10 px-4 py-1.5 text-xs"
                      onClick={() => void openDocument(doc.id)}
                    >
                      <Play size={13} />
                      <span>{pct > 0 ? `Resume page ${doc.lastPageIndex + 1}` : 'Open & Read'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Remove PDF from library?"
        description={
          deleteTarget
            ? `"${deleteTarget.title}" will be removed from this device's local storage.`
            : ''
        }
        confirmLabel="Remove PDF"
        danger
        extraCheckbox={{
          label: 'Keep saved reading position, bookmarks, and history (relink later if you re-import)',
          checked: keepProgress,
          onChange: setKeepProgress,
        }}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void removeDocument(deleteTarget.id, keepProgress);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
