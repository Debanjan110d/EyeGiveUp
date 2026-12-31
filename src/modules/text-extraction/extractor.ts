import type { PDFDocumentProxy } from 'pdfjs-dist';
import { db } from '../offline-storage/db';
import { logDiagnostic } from '../offline-storage/logger';
import {
  structurePageItems,
  type RawTextItem,
} from '../document-structuring/structurer';
import type { DocumentPageRecord, TableReadMode } from '../types';

export interface ExtractPageOptions {
  mathToSpeech?: boolean;
  tableReadMode?: TableReadMode;
  forceRefresh?: boolean;
}

const MIN_SELECTABLE_CHARS = 18;

/**
 * Extracts text items and viewport coordinates from a PDF.js page, structures them into
 * logical reading blocks, and caches the result in IndexedDB (`documentPages`).
 */
export async function extractAndCachePage(
  pdfDoc: PDFDocumentProxy,
  documentId: string,
  pageIndex: number,
  options: ExtractPageOptions = {},
): Promise<DocumentPageRecord> {
  const id = `${documentId}:${pageIndex}`;

  if (!options.forceRefresh) {
    const cached = await db.documentPages.get(id);
    if (cached && cached.extractionStatus !== 'pending' && cached.extractionStatus !== 'failed') {
      return cached;
    }
  }

  try {
    const page = await pdfDoc.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const rawItems: RawTextItem[] = [];
    for (const entry of textContent.items) {
      if (!('str' in entry)) continue;
      const str = entry.str;
      if (!str || !str.trim()) continue;

      // Convert PDF coordinate space (origin bottom-left) to viewport space (origin top-left)
      const tx = entry.transform;
      const fontSize = Math.hypot(tx[0], tx[1]) || entry.height || 12;
      const x = tx[4];
      const yBottom = viewport.height - tx[5];
      const height = Math.max(entry.height || fontSize, 4);
      const yTop = yBottom - height;
      const width = Math.max(entry.width || str.length * fontSize * 0.45, 1);

      rawItems.push({
        str,
        x,
        y: yTop,
        width,
        height,
        fontSize,
        fontName: entry.fontName || '',
        hasEOL: entry.hasEOL,
      });
    }

    const totalChars = rawItems.reduce((sum, it) => sum + it.str.trim().length, 0);
    const hasSelectableText = totalChars >= MIN_SELECTABLE_CHARS;

    const structured = structurePageItems(rawItems, {
      pageIndex,
      pageWidth: viewport.width,
      pageHeight: viewport.height,
      mathToSpeech: options.mathToSpeech ?? true,
      tableReadMode: options.tableReadMode ?? 'structured',
    });

    const record: DocumentPageRecord = {
      id,
      documentId,
      pageIndex,
      width: viewport.width,
      height: viewport.height,
      columnCount: structured.columnCount,
      extractedText: structured.extractedText,
      structuredBlocks: structured.blocks,
      extractionStatus: hasSelectableText ? 'extracted' : 'ocr_needed',
      hasSelectableText,
    };

    await db.documentPages.put(record);
    return record;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logDiagnostic('error', 'text-extraction', `Failed to extract page ${pageIndex + 1}`, err);
    const failed: DocumentPageRecord = {
      id,
      documentId,
      pageIndex,
      width: 612,
      height: 792,
      columnCount: 1,
      extractedText: '',
      structuredBlocks: [],
      extractionStatus: 'failed',
      hasSelectableText: false,
      errorMessage: message,
    };
    await db.documentPages.put(failed);
    return failed;
  }
}

export interface OcrProgressCallback {
  (progress: { pageIndex: number; ratio: number; status: string }): void;
}

/**
 * Runs local offline OCR via dynamically imported `tesseract.js` on a single scanned PDF page.
 * Renders the page to an offscreen canvas at 2x scale for crisp recognition, stores word
 * bounding boxes and mean confidence in IndexedDB.
 */
export async function runLocalOcrOnPage(
  pdfDoc: PDFDocumentProxy,
  documentId: string,
  pageIndex: number,
  onProgress?: OcrProgressCallback,
  signal?: AbortSignal,
): Promise<DocumentPageRecord> {
  onProgress?.({ pageIndex, ratio: 0.05, status: 'Rendering scanned page…' });

  const page = await pdfDoc.getPage(pageIndex + 1);
  const scale = 2.0;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create canvas context for OCR.');
  }

  await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
  if (signal?.aborted) {
    throw new DOMException('OCR cancelled', 'AbortError');
  }

  onProgress?.({ pageIndex, ratio: 0.15, status: 'Loading local OCR engine (Tesseract.js)…' });

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        onProgress?.({
          pageIndex,
          ratio: 0.2 + (m.progress || 0) * 0.75,
          status: `Recognizing text (${Math.round((m.progress || 0) * 100)}%)…`,
        });
      }
    },
  });

  try {
    const result = await worker.recognize(canvas);
    const data = result.data as unknown as {
      text: string;
      confidence: number;
      words?: Array<{
        text: string;
        bbox: { x0: number; y0: number; x1: number; y1: number };
      }>;
    };

    const rawItems: RawTextItem[] = [];
    if (Array.isArray(data.words) && data.words.length > 0) {
      for (const w of data.words) {
        if (!w.text || !w.text.trim()) continue;
        const x = w.bbox.x0 / scale;
        const y = w.bbox.y0 / scale;
        const width = Math.max(1, (w.bbox.x1 - w.bbox.x0) / scale);
        const height = Math.max(6, (w.bbox.y1 - w.bbox.y0) / scale);
        rawItems.push({
          str: w.text,
          x,
          y,
          width,
          height,
          fontSize: height,
          fontName: 'ocr',
        });
      }
    } else if (data.text.trim()) {
      // Line fallback when Tesseract omits word bboxes
      const baseViewport = page.getViewport({ scale: 1 });
      const lines = data.text.split('\n').filter((l) => l.trim());
      lines.forEach((lineText, idx) => {
        rawItems.push({
          str: lineText.trim(),
          x: baseViewport.width * 0.08,
          y: 40 + idx * 18,
          width: baseViewport.width * 0.84,
          height: 14,
          fontSize: 12,
          fontName: 'ocr',
        });
      });
    }

    const baseViewport = page.getViewport({ scale: 1 });
    const confidence = Math.round(data.confidence ?? 0);
    const structured = structurePageItems(rawItems, {
      pageIndex,
      pageWidth: baseViewport.width,
      pageHeight: baseViewport.height,
      ocrConfidence: confidence,
    });

    const record: DocumentPageRecord = {
      id: `${documentId}:${pageIndex}`,
      documentId,
      pageIndex,
      width: baseViewport.width,
      height: baseViewport.height,
      columnCount: structured.columnCount,
      extractedText: structured.extractedText,
      structuredBlocks: structured.blocks,
      extractionStatus: 'ocr_done',
      hasSelectableText: structured.extractedText.length > 0,
      ocrConfidence: confidence,
    };

    await db.documentPages.put(record);
    onProgress?.({ pageIndex, ratio: 1, status: `OCR complete (${confidence}% confidence)` });
    return record;
  } finally {
    await worker.terminate();
    canvas.width = 0;
    canvas.height = 0;
  }
}
