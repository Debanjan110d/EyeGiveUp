import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Columns,
  Eye,
  FileScan,
  FileText,
  Layers,
  Loader2,
  Play,
  TextSelect,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import { renderPdfPageToCanvas } from '../../modules/pdf-engine/pdfEngine';
import type { StructuredBlock } from '../../modules/types';

type ViewMode = 'pdf' | 'blocks';

export function PdfViewer() {
  const activeDocument = useAppStore((s) => s.activeDocument);
  const activePdfProxy = useAppStore((s) => s.activePdfProxy);
  const activePage = useAppStore((s) => s.activePage);
  const playback = useAppStore((s) => s.playback);
  const settings = useAppStore((s) => s.settings);
  const ocrProgress = useAppStore((s) => s.ocrProgress);
  const selectedText = useAppStore((s) => s.selectedText);

  const navigateToPage = useAppStore((s) => s.navigateToPage);
  const startFromBlock = useAppStore((s) => s.startFromBlock);
  const startFromSelection = useAppStore((s) => s.startFromSelection);
  const setSelectedText = useAppStore((s) => s.setSelectedText);
  const runOcrOnCurrentPage = useAppStore((s) => s.runOcrOnCurrentPage);
  const addBookmarkHere = useAppStore((s) => s.addBookmarkHere);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const [viewMode, setViewMode] = useState<ViewMode>('pdf');
  const [zoom, setZoom] = useState(1.0);
  const [pageInput, setPageInput] = useState('1');
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [renderError, setRenderError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeBlockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activePage) setPageInput(String(activePage.pageIndex + 1));
  }, [activePage?.pageIndex]);

  // Render visible PDF page to canvas lazily with AbortController cancellation
  useEffect(() => {
    if (viewMode !== 'pdf' || !activePdfProxy || !activePage || !canvasRef.current || !scrollContainerRef.current) {
      return;
    }

    const abort = new AbortController();
    let mounted = true;
    setRendering(true);
    setRenderError(null);

    const availableWidth = Math.max(280, Math.min(1000, scrollContainerRef.current.clientWidth - 48));
    const targetWidth = Math.round(availableWidth * zoom);

    void renderPdfPageToCanvas(activePdfProxy, activePage.pageIndex, canvasRef.current, targetWidth, abort.signal)
      .then((dims) => {
        if (!mounted) return;
        setCanvasSize({ width: dims.width, height: dims.height });
        setRendering(false);
      })
      .catch((err) => {
        if (!mounted || (err instanceof DOMException && err.name === 'AbortError')) return;
        setRenderError(err instanceof Error ? err.message : 'Failed to render PDF page.');
        setRendering(false);
      });

    return () => {
      mounted = false;
      abort.abort();
    };
  }, [activePdfProxy, activePage?.pageIndex, activePage?.documentId, zoom, viewMode]);

  // Auto-scroll to currently spoken paragraph/sentence highlight
  useEffect(() => {
    if (!settings.autoScroll || !activeBlockRef.current) return;
    activeBlockRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [playback.currentUnit?.block.id, playback.currentUnit?.sentence.index, settings.autoScroll]);

  const readableBlocks = useMemo(() => {
    if (!activePage) return [];
    return settings.skipHeadersFooters
      ? activePage.structuredBlocks.filter((b) => b.type !== 'header' && b.type !== 'footer')
      : activePage.structuredBlocks;
  }, [activePage, settings.skipHeadersFooters]);

  if (!activeDocument || !activePage) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <FileText size={32} style={{ color: 'var(--text-muted)' }} className="mb-3" />
        <h2 className="text-base font-semibold">No document open</h2>
        <p className="mt-1 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
          Import a PDF or pick a recent file from your local library to begin reading.
        </p>
        <button
          type="button"
          className="brutal-btn brutal-btn-accent mt-4 px-4 py-2 text-sm"
          onClick={() => setActiveView('library')}
        >
          Go to Library
        </button>
      </div>
    );
  }

  const handlePageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(pageInput, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= activeDocument.pageCount) {
      void navigateToPage(num - 1, false);
    } else {
      setPageInput(String(activePage.pageIndex + 1));
    }
  };

  const currentBlockId = playback.currentUnit?.block.id;
  const currentSentenceIdx = playback.currentUnit?.sentence.index;
  const currentUnit = playback.currentUnit;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 md:px-4"
        style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
      >
        {/* Page navigation */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="brutal-btn h-8 w-8 p-0"
            aria-label="Previous page"
            disabled={activePage.pageIndex <= 0}
            onClick={() => void navigateToPage(activePage.pageIndex - 1, false)}
          >
            <ChevronLeft size={16} />
          </button>
          <form onSubmit={handlePageSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Go to page number"
              className="font-mono-tech h-8 w-12 border text-center text-xs"
              style={{
                background: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 4,
              }}
            />
            <span className="font-mono-tech text-xs" style={{ color: 'var(--text-muted)' }}>
              / {activeDocument.pageCount}
            </span>
          </form>
          <button
            type="button"
            className="brutal-btn h-8 w-8 p-0"
            aria-label="Next page"
            disabled={activePage.pageIndex >= activeDocument.pageCount - 1}
            onClick={() => void navigateToPage(activePage.pageIndex + 1, false)}
          >
            <ChevronRight size={16} />
          </button>

          {activePage.columnCount > 1 && (
            <span
              className="font-mono-tech ml-2 hidden items-center gap-1 border px-1.5 py-0.5 text-[10px] tracking-wider uppercase sm:inline-flex"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)', borderRadius: 2 }}
              title="Multi-column reading order detected"
            >
              <Columns size={11} />
              {activePage.columnCount}-col
            </span>
          )}
        </div>

        {/* View toggle + zoom + actions */}
        <div className="flex items-center gap-1.5">
          <div className="flex border" style={{ borderColor: 'var(--border)', borderRadius: 4, overflow: 'hidden' }}>
            <button
              type="button"
              className="flex h-8 items-center gap-1 px-2.5 text-xs font-medium"
              style={{
                background: viewMode === 'pdf' ? 'var(--accent)' : 'var(--surface)',
                color: viewMode === 'pdf' ? 'var(--accent-ink)' : 'var(--text-secondary)',
              }}
              onClick={() => setViewMode('pdf')}
            >
              <Eye size={13} />
              <span className="hidden sm:inline">PDF</span>
            </button>
            <button
              type="button"
              className="flex h-8 items-center gap-1 px-2.5 text-xs font-medium"
              style={{
                background: viewMode === 'blocks' ? 'var(--accent)' : 'var(--surface)',
                color: viewMode === 'blocks' ? 'var(--accent-ink)' : 'var(--text-secondary)',
              }}
              onClick={() => setViewMode('blocks')}
            >
              <Layers size={13} />
              <span className="hidden sm:inline">Structured Text</span>
            </button>
          </div>

          {viewMode === 'pdf' && (
            <>
              <button
                type="button"
                className="brutal-btn h-8 w-8 p-0"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
              >
                <ZoomOut size={14} />
              </button>
              <span className="font-mono-tech hidden w-11 text-center text-xs sm:inline" style={{ color: 'var(--text-muted)' }}>
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                className="brutal-btn h-8 w-8 p-0"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
              >
                <ZoomIn size={14} />
              </button>
            </>
          )}

          {selectedText && (
            <button
              type="button"
              className="brutal-btn brutal-btn-accent h-8 px-2.5 text-xs"
              onClick={() => void startFromSelection(selectedText)}
            >
              <TextSelect size={13} />
              <span>Read Selection</span>
            </button>
          )}

          <button
            type="button"
            className="brutal-btn h-8 w-8 p-0"
            aria-label="Bookmark current position"
            title="Bookmark this spot (B)"
            onClick={() => void addBookmarkHere()}
          >
            <BookmarkPlus size={14} />
          </button>
        </div>
      </div>

      {/* Notices: recovery / scanned OCR / low confidence */}
      {playback.recoveryNotice && (
        <div
          className="flex items-center gap-2 border-b px-4 py-2 text-xs"
          style={{ background: 'var(--info-muted)', borderColor: 'var(--info)', color: 'var(--info)' }}
        >
          <AlertTriangle size={14} />
          <span>{playback.recoveryNotice}</span>
        </div>
      )}

      {(activePage.extractionStatus === 'ocr_needed' || ocrProgress) && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-xs"
          style={{ background: 'var(--warning-muted)', borderColor: 'var(--warning)', color: 'var(--text)' }}
        >
          <div className="flex items-center gap-2">
            {ocrProgress ? <Loader2 size={14} className="animate-spin" /> : <FileScan size={14} style={{ color: 'var(--warning)' }} />}
            <span>
              {ocrProgress
                ? `${ocrProgress.status}`
                : 'This page appears to be scanned (minimal selectable text). Run local offline OCR to extract readable text.'}
            </span>
          </div>
          {!ocrProgress && (
            <button
              type="button"
              className="brutal-btn brutal-btn-accent px-3 py-1 text-xs"
              onClick={() => void runOcrOnCurrentPage()}
            >
              Run Local OCR
            </button>
          )}
        </div>
      )}

      {activePage.extractionStatus === 'ocr_done' && (activePage.ocrConfidence ?? 100) < 70 && (
        <div
          className="flex items-center gap-2 border-b px-4 py-2 text-xs"
          style={{ background: 'var(--warning-muted)', borderColor: 'var(--warning)', color: 'var(--warning)' }}
        >
          <AlertTriangle size={14} />
          <span>Low OCR confidence ({activePage.ocrConfidence}%). Some words on this scanned page may be inaccurate.</span>
        </div>
      )}

      {/* Main viewport */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-auto p-4 md:p-6"
        onMouseUp={() => {
          const sel = window.getSelection()?.toString().trim() ?? '';
          if (sel.length >= 4) setSelectedText(sel.slice(0, 260));
        }}
      >
        {viewMode === 'pdf' ? (
          <div className="mx-auto flex w-fit flex-col items-center">
            {renderError ? (
              <div className="border p-6 text-sm" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
                {renderError}
              </div>
            ) : (
              <div
                className="relative border"
                style={{
                  borderColor: 'var(--border-strong)',
                  background: '#FFFFFF',
                  boxShadow: '8px 8px 0px #0B050F',
                }}
              >
                <canvas ref={canvasRef} className="block" />
                {rendering && (
                  <div className="absolute inset-0 flex items-center justify-center bg-[#150B1B]/30">
                    <Loader2 size={28} className="animate-spin text-[#FF3D0A]" />
                  </div>
                )}

                {/* Clickable & synchronized highlight overlay mapped to PDF coordinates */}
                {canvasSize.width > 0 && (
                  <div
                    className="absolute inset-0"
                    style={{ width: canvasSize.width, height: canvasSize.height }}
                  >
                    {readableBlocks.map((block) => {
                      const isActiveBlock = settings.highlightEnabled && block.id === currentBlockId;
                      return (
                        <div
                          key={block.id}
                          ref={isActiveBlock ? activeBlockRef : undefined}
                          role="button"
                          tabIndex={0}
                          aria-label={`Start reading from ${block.type} ${block.paragraphIndex + 1}`}
                          title="Click to start reading from here"
                          onClick={() => void startFromBlock(block.id, 0)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void startFromBlock(block.id, 0);
                            }
                          }}
                          className="group absolute cursor-pointer transition-colors hover:outline hover:outline-2 hover:outline-[#FF3D0A]"
                          style={{
                            left: `${block.box.x * 100}%`,
                            top: `${block.box.y * 100}%`,
                            width: `${Math.max(2, block.box.width * 100)}%`,
                            height: `${Math.max(1.5, block.box.height * 100)}%`,
                            background:
                              isActiveBlock && settings.highlightParagraph
                                ? 'var(--highlight-paragraph)'
                                : 'transparent',
                            outline:
                              isActiveBlock && settings.highlightParagraph
                                ? '2px solid #FF3D0A'
                                : undefined,
                            borderRadius: 0,
                          }}
                        >
                          <span
                            className="font-mono-tech pointer-events-none absolute -top-5 left-0 hidden rounded-xs px-1.5 py-0.5 text-[10px] font-semibold group-hover:inline-flex items-center gap-1"
                            style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}
                          >
                            <Play size={9} /> Read here
                          </span>
                        </div>
                      );
                    })}

                    {/* Sentence-level sub-boxes */}
                    {settings.highlightEnabled &&
                      settings.highlightSentence &&
                      currentUnit &&
                      currentUnit.pageIndex === activePage.pageIndex &&
                      currentUnit.sentence.boxes.map((b, i) => (
                        <div
                          key={`sb-${i}`}
                          className="pointer-events-none absolute"
                          style={{
                            left: `${b.x * 100}%`,
                            top: `${b.y * 100}%`,
                            width: `${Math.max(1, b.width * 100)}%`,
                            height: `${Math.max(1, b.height * 100)}%`,
                            background: 'var(--highlight-sentence)',
                            borderRadius: 2,
                          }}
                        />
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* Synchronized live sentence strip below canvas for crystal-clear word highlighting */}
            {currentUnit && currentUnit.pageIndex === activePage.pageIndex && (
              <div
                className="mt-4 w-full max-w-[780px] border p-3.5 text-sm leading-relaxed"
                style={{ background: 'var(--surface)', borderColor: 'var(--border-strong)', borderRadius: 4 }}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10px] tracking-wider uppercase" style={{ color: 'var(--accent)' }}>
                    Active Sentence • {currentUnit.block.type} • P{activePage.pageIndex + 1}
                  </span>
                  <span
                    className="font-mono-tech text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                    title="Exact timing source used for highlighting"
                  >
                    {playback.precision === 'word-boundary'
                      ? 'Exact word boundary'
                      : playback.precision === 'char-proportion'
                        ? 'Estimated word sync'
                        : 'Sentence sync'}
                  </span>
                </div>
                <SentenceWords
                  block={currentUnit.block}
                  sentenceIndex={currentUnit.sentence.index}
                  activeWordIndex={playback.activeWordIndex}
                  highlightWord={settings.highlightEnabled && settings.highlightWord}
                />
              </div>
            )}
          </div>
        ) : (
          /* Structured Reading Blocks view — great for mobile/tablet reading & exact word sync */
          <div className="mx-auto max-w-3xl space-y-3">
            <div className="flex items-center justify-between border-b pb-2 text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
              <span>
                Click any block to start reading from that paragraph.
                {settings.skipHeadersFooters ? ' Repeating headers/footers hidden.' : ' Showing all blocks.'}
              </span>
              <span className="font-mono-tech">{readableBlocks.length} blocks</span>
            </div>

            {readableBlocks.length === 0 ? (
              <div className="border p-8 text-center text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                No readable text blocks detected on this page.
              </div>
            ) : (
              readableBlocks.map((block) => {
                const isBlockActive = block.id === currentBlockId;
                return (
                  <div
                    key={block.id}
                    ref={isBlockActive ? activeBlockRef : undefined}
                    onClick={() => void startFromBlock(block.id, 0)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void startFromBlock(block.id, 0);
                      }
                    }}
                    className="cursor-pointer border p-4 transition-colors"
                    style={{
                      background:
                        isBlockActive && settings.highlightEnabled && settings.highlightParagraph
                          ? 'var(--highlight-paragraph)'
                          : 'var(--surface)',
                      borderColor: isBlockActive ? 'var(--accent)' : 'var(--border)',
                      borderRadius: 4,
                    }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span
                        className="font-mono-tech text-[10px] tracking-wider uppercase"
                        style={{ color: isBlockActive ? 'var(--accent)' : 'var(--text-muted)' }}
                      >
                        {block.type.replace('_', ' ')} {block.paragraphIndex >= 0 ? `#${block.paragraphIndex + 1}` : ''}
                        {block.ocrConfidence !== undefined ? ` • OCR ${block.ocrConfidence}%` : ''}
                      </span>
                      <span className="font-mono-tech text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        Start here
                      </span>
                    </div>

                    {block.type === 'table' && block.tableData ? (
                      <div className="overflow-x-auto border-2" style={{ borderColor: 'var(--border)' }}>
                        <table className="w-full border-collapse text-left text-xs">
                          <thead style={{ background: '#1B2B4B', color: '#FFFFFF' }}>
                            <tr>
                              {block.tableData.headers.map((h, hIdx) => (
                                <th
                                  key={hIdx}
                                  className="font-heading border-b-2 border-r px-3 py-2 text-xs font-bold uppercase last:border-r-0"
                                  style={{ borderColor: 'var(--border)' }}
                                >
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {block.tableData.rows.map((row, rIdx) => {
                              // When tableReadMode is structured, sentence index 0 is the intro line, so Row 1 is index 1.
                              const targetSentenceIdx = settings.tableReadMode === 'structured' ? rIdx + 1 : rIdx;
                              const isRowActive =
                                isBlockActive &&
                                settings.highlightEnabled &&
                                currentSentenceIdx === targetSentenceIdx;
                              return (
                                <tr
                                  key={rIdx}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void startFromBlock(block.id, targetSentenceIdx);
                                  }}
                                  className="cursor-pointer border-t transition-colors hover:bg-[#FF3D0A]/15"
                                  style={{
                                    borderColor: 'var(--border)',
                                    background: isRowActive ? 'rgba(255, 61, 10, 0.25)' : 'var(--bg)',
                                    outline: isRowActive ? '2px solid #FF3D0A' : undefined,
                                  }}
                                >
                                  {row.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="border-r px-3 py-2 align-top text-xs leading-relaxed last:border-r-0"
                                      style={{ borderColor: 'var(--border)' }}
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div
                        className={
                          block.type === 'heading'
                            ? 'text-lg font-semibold leading-snug'
                            : block.type === 'code'
                              ? 'font-mono-tech whitespace-pre-wrap text-xs leading-relaxed'
                              : 'text-[15px] leading-relaxed'
                        }
                      >
                        {block.sentences.map((sent) => {
                          const isSentActive =
                            isBlockActive && sent.index === currentSentenceIdx && settings.highlightEnabled;
                          return (
                            <span
                              key={sent.index}
                              className="mr-1 px-0.5"
                              style={{
                                background:
                                  isSentActive && settings.highlightSentence
                                    ? 'var(--highlight-sentence)'
                                    : 'transparent',
                                borderRadius: 0,
                              }}
                            >
                              {isSentActive && settings.highlightWord ? (
                                <SentenceWords
                                  block={block}
                                  sentenceIndex={sent.index}
                                  activeWordIndex={playback.activeWordIndex}
                                  highlightWord
                                />
                              ) : (
                                sent.text
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SentenceWords({
  block,
  sentenceIndex,
  activeWordIndex,
  highlightWord,
}: {
  block: StructuredBlock;
  sentenceIndex: number;
  activeWordIndex: number;
  highlightWord: boolean;
}) {
  const sent = block.sentences[sentenceIndex] ?? block.sentences[0];
  if (!sent) return <>{block.text}</>;
  return (
    <>
      {sent.words.map((w, i) => {
        const isWordActive = highlightWord && w.index === activeWordIndex;
        return (
          <span
            key={w.index}
            style={
              isWordActive
                ? {
                    background: 'var(--highlight-word)',
                    color: 'var(--highlight-word-ink)',
                    borderRadius: 0,
                    padding: '0 3px',
                  }
                : undefined
            }
          >
            {w.text}
            {i < sent.words.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </>
  );
}
