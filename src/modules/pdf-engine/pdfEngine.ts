import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { db } from '../offline-storage/db';
import { logDiagnostic } from '../offline-storage/logger';
import { fingerprintPdfBuffer } from '../document-structuring/hash';
import type { DocumentRecord } from '../types';

// Configure local bundled worker so PDF.js works 100% offline with zero CDN dependency.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const MAX_CACHED_DOCS = 3;
const docCache = new Map<string, pdfjsLib.PDFDocumentProxy>();

function touchCache(documentId: string, doc: pdfjsLib.PDFDocumentProxy): void {
  if (docCache.has(documentId)) {
    docCache.delete(documentId);
  }
  docCache.set(documentId, doc);
  while (docCache.size > MAX_CACHED_DOCS) {
    const oldestKey = docCache.keys().next().value;
    if (!oldestKey) break;
    const oldDoc = docCache.get(oldestKey);
    docCache.delete(oldestKey);
    void oldDoc?.destroy().catch(() => {});
  }
}

export function cleanPdfTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled PDF';
}

export interface ImportPdfResult {
  document: DocumentRecord;
  duplicateOf?: DocumentRecord;
  isNew: boolean;
}

/**
 * Validates and imports a local PDF file into IndexedDB without uploading anything externally.
 * Detects duplicates by content fingerprint so users can jump straight back to saved progress.
 */
export async function importPdfFile(
  file: File,
  collection = 'General',
): Promise<ImportPdfResult> {
  if (!file || file.size === 0) {
    throw new Error('Selected file is empty.');
  }
  const isPdfExtension = /\.pdf$/i.test(file.name);
  const isPdfMime = file.type === 'application/pdf' || file.type === '';
  if (!isPdfExtension && !isPdfMime) {
    throw new Error(`"${file.name}" does not appear to be a PDF file.`);
  }

  const buffer = await file.arrayBuffer();
  // Validate PDF magic header ("%PDF-") in the first 1024 bytes
  const headerSample = new TextDecoder('ascii', { fatal: false }).decode(
    new Uint8Array(buffer, 0, Math.min(1024, buffer.byteLength)),
  );
  if (!headerSample.includes('%PDF-')) {
    throw new Error(`"${file.name}" is missing a valid PDF header and may be corrupted.`);
  }

  const fingerprint = await fingerprintPdfBuffer(buffer);
  const existing = await db.documents.where('fingerprint').equals(fingerprint).first();
  if (existing) {
    const hasBlob = await db.documentBlobs.get(existing.id);
    if (!hasBlob) {
      // Restore missing blob after a metadata-only backup restore!
      await db.documentBlobs.put({
        documentId: existing.id,
        blob: new Blob([buffer], { type: 'application/pdf' }),
      });
    }
    const updated: DocumentRecord = { ...existing, lastOpenedAt: Date.now() };
    await db.documents.put(updated);
    return { document: updated, duplicateOf: existing, isNew: false };
  }

  // Open briefly with PDF.js to read authoritative page count and metadata title
  let pageCount = 0;
  let pdfTitle = '';
  try {
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
    const proxy = await loadingTask.promise;
    pageCount = proxy.numPages;
    try {
      const meta = await proxy.getMetadata();
      const info = meta.info as Record<string, unknown> | undefined;
      if (info && typeof info.Title === 'string' && info.Title.trim().length >= 3) {
        pdfTitle = info.Title.trim();
      }
    } catch {
      // Metadata optional
    }
    await proxy.destroy();
  } catch (err) {
    logDiagnostic('error', 'pdf-engine', `Failed to parse PDF "${file.name}"`, err);
    throw new Error(
      `Could not open "${file.name}". It may be password-protected, corrupted, or unsupported. (${err instanceof Error ? err.message : 'unknown error'})`,
    );
  }

  if (pageCount <= 0) {
    throw new Error(`"${file.name}" contains 0 readable pages.`);
  }

  const id =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const now = Date.now();
  const docRecord: DocumentRecord = {
    id,
    title: pdfTitle || cleanPdfTitle(file.name),
    fileName: file.name,
    fileSize: file.size,
    pageCount,
    fingerprint,
    importedAt: now,
    lastOpenedAt: now,
    collection,
    estimatedWords: 0,
    progressRatio: 0,
    lastPageIndex: 0,
    scannedPageCount: 0,
    extractionComplete: false,
  };

  try {
    await db.transaction('rw', [db.documents, db.documentBlobs], async () => {
      await db.documents.put(docRecord);
      await db.documentBlobs.put({
        documentId: id,
        blob: new Blob([buffer], { type: 'application/pdf' }),
      });
    });
  } catch (err) {
    logDiagnostic('error', 'pdf-engine', 'Storage quota error while saving PDF', err);
    throw new Error(
      'Unable to save PDF locally. Your browser storage quota may be full — remove unused documents or model packs and try again.',
    );
  }

  return { document: docRecord, isNew: true };
}

export async function loadPdfDocumentProxy(documentId: string): Promise<pdfjsLib.PDFDocumentProxy> {
  const cached = docCache.get(documentId);
  if (cached) {
    touchCache(documentId, cached);
    return cached;
  }

  const blobRecord = await db.documentBlobs.get(documentId);
  if (!blobRecord) {
    throw new Error(
      'The original PDF file is not stored on this device. If this entry came from a metadata backup, re-import the same PDF to relink your saved progress.',
    );
  }

  const arrayBuffer = await blobRecord.blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    cMapPacked: true,
  });
  const proxy = await loadingTask.promise;
  touchCache(documentId, proxy);
  return proxy;
}

export async function disposePdfDocument(documentId: string): Promise<void> {
  const existing = docCache.get(documentId);
  if (existing) {
    docCache.delete(documentId);
    await existing.destroy().catch(() => {});
  }
}

export async function renderPdfPageToCanvas(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageIndex: number,
  canvas: HTMLCanvasElement,
  targetWidth: number,
  signal?: AbortSignal,
): Promise<{ width: number; height: number; scale: number }> {
  const page = await pdfDoc.getPage(pageIndex + 1);
  if (signal?.aborted) throw new DOMException('Render aborted', 'AbortError');

  const unscaled = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssScale = Math.max(0.25, targetWidth / Math.max(1, unscaled.width));
  const viewport = page.getViewport({ scale: cssScale * dpr });

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(unscaled.width * cssScale)}px`;
  canvas.style.height = `${Math.floor(unscaled.height * cssScale)}px`;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  } as Parameters<typeof page.render>[0]);

  const onAbort = () => {
    try {
      renderTask.cancel();
    } catch {
      // ignore
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await renderTask.promise;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  return {
    width: Math.floor(unscaled.width * cssScale),
    height: Math.floor(unscaled.height * cssScale),
    scale: cssScale,
  };
}
