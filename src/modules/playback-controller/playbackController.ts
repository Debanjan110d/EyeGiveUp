import type { PDFDocumentProxy } from 'pdfjs-dist';
import { extractAndCachePage } from '../text-extraction/extractor';
import {
  buildPageReadingUnits,
  findCurrentHeading,
  findNextSectionIndex,
  mapAudioTimeToWord,
  mapCharOffsetToWord,
  stepParagraph,
  stepUnitsBySeconds,
  type ReadingUnit,
} from '../reading-engine/readingEngine';
import {
  buildReadingPosition,
  PositionPersister,
  persistPositionNow,
  resolvePositionOnPage,
} from '../position-tracker/positionTracker';
import { SessionTracker } from '../history/history';
import { SystemTtsEngine } from '../speech-engine/systemTtsEngine';
import { KokoroTtsEngine, type KokoroLoadProgress } from '../speech-engine/kokoroTtsEngine';
import type { TtsEngine } from '../speech-engine/types';
import { logDiagnostic } from '../offline-storage/logger';
import type {
  AppSettings,
  DocumentPageRecord,
  DocumentRecord,
  PlaybackState,
  ReadingPosition,
  TrackingPrecision,
} from '../types';

export interface PlaybackSnapshot {
  state: PlaybackState;
  documentId: string | null;
  pageIndex: number;
  unitIndex: number;
  totalUnitsOnPage: number;
  currentUnit: ReadingUnit | null;
  activeWordIndex: number;
  activeWordText: string;
  precision: TrackingPrecision;
  elapsedSec: number;
  totalSec: number;
  progressRatio: number;
  errorMessage: string | null;
  recoveryNotice: string | null;
  lastSavedAt: number | null;
}

export interface PlaybackCallbacks {
  onSnapshot: (snap: PlaybackSnapshot) => void;
  onPageChanged: (page: DocumentPageRecord) => void;
  onTtsSpeakingChange: (speaking: boolean, text?: string) => void;
  onKokoroProgress?: (progress: KokoroLoadProgress) => void;
}

/**
 * Central finite-state playback controller coordinating:
 * - PDF page extraction & continuous cross-page reading
 * - Chunk-based TTS generation & bounded prefetching
 * - AbortController cancellation (eliminating stale chunks / duplicate paragraphs)
 * - Exact & honest word-level tracking + debounced crash-safe persistence
 * - MediaSession hardware / lock-screen controls
 */
export class PlaybackController {
  readonly systemEngine = new SystemTtsEngine();
  readonly kokoroEngine = new KokoroTtsEngine();

  private readonly persister = new PositionPersister();
  private readonly sessionTracker = new SessionTracker();
  private readonly callbacks: PlaybackCallbacks;

  private settings: AppSettings;
  private pdfDoc: PDFDocumentProxy | null = null;
  private documentRecord: DocumentRecord | null = null;
  private currentPage: DocumentPageRecord | null = null;
  private units: ReadingUnit[] = [];

  private state: PlaybackState = 'idle';
  private pageIndex = 0;
  private unitIndex = 0;
  private activeWordIndex = 0;
  private activeWordText = '';
  private precision: TrackingPrecision = 'sentence';
  private elapsedSec = 0;
  private totalSec = 0;
  private errorMessage: string | null = null;
  private recoveryNotice: string | null = null;
  private lastSavedAt: number | null = null;
  private lastPosition: ReadingPosition | null = null;

  private opCounter = 0;
  private activeAbort: AbortController | null = null;
  private isLoopRunning = false;

  constructor(settings: AppSettings, callbacks: PlaybackCallbacks) {
    this.settings = { ...settings };
    this.kokoroEngine.setBackend(settings.kokoroBackend ?? 'wasm-q8');
    this.callbacks = callbacks;
    this.wireMediaSession();
  }

  private getEngine(): TtsEngine {
    if (this.settings.ttsEngine === 'kokoro' && this.kokoroEngine.isAvailable()) {
      return this.kokoroEngine;
    }
    return this.systemEngine;
  }

  updateSettings(partial: Partial<AppSettings>): void {
    const prevSkip = this.settings.skipHeadersFooters;
    const prevMath = this.settings.mathToSpeech;
    const prevTable = this.settings.tableReadMode;
    this.settings = { ...this.settings, ...partial };

    if (typeof partial.speechRate === 'number') {
      this.kokoroEngine.setLiveRate?.(partial.speechRate);
    }
    if (typeof partial.volume === 'number') {
      this.kokoroEngine.setLiveVolume?.(partial.volume);
    }
    if (partial.kokoroBackend) {
      this.kokoroEngine.setBackend(partial.kokoroBackend);
    }

    // Rebuild reading units immediately if structuring/reading rules changed
    if (
      this.currentPage &&
      (prevSkip !== this.settings.skipHeadersFooters ||
        prevMath !== this.settings.mathToSpeech ||
        prevTable !== this.settings.tableReadMode)
    ) {
      const oldBlockId = this.units[this.unitIndex]?.block.id;
      this.units = buildPageReadingUnits(this.currentPage, {
        skipHeadersFooters: this.settings.skipHeadersFooters,
        mathToSpeech: this.settings.mathToSpeech,
        tableReadMode: this.settings.tableReadMode,
      });
      if (oldBlockId) {
        const idx = this.units.findIndex((u) => u.block.id === oldBlockId);
        this.unitIndex = idx >= 0 ? idx : 0;
      }
      this.kokoroEngine.clearPrefetch();
      this.emit();
    }
  }

  attachDocument(
    doc: DocumentRecord,
    pdfDoc: PDFDocumentProxy,
    initialPage: DocumentPageRecord,
    savedPos?: ReadingPosition,
  ): void {
    this.cancelActiveSpeech();
    void this.sessionTracker.end();

    this.documentRecord = doc;
    this.pdfDoc = pdfDoc;
    this.currentPage = initialPage;
    this.pageIndex = initialPage.pageIndex;
    this.errorMessage = null;
    this.recoveryNotice = null;
    this.kokoroEngine.clearPrefetch();

    this.units = buildPageReadingUnits(initialPage, {
      skipHeadersFooters: this.settings.skipHeadersFooters,
      mathToSpeech: this.settings.mathToSpeech,
      tableReadMode: this.settings.tableReadMode,
    });

    if (savedPos && savedPos.pageIndex === initialPage.pageIndex) {
      const resolved = resolvePositionOnPage(savedPos, initialPage, this.settings.skipHeadersFooters);
      if (resolved) {
        const idx = this.units.findIndex(
          (u) => u.block.id === resolved.block.id && u.sentence.index === resolved.sentenceIndex,
        );
        this.unitIndex = idx >= 0 ? idx : 0;
        this.activeWordIndex = resolved.wordIndex;
        this.activeWordText = savedPos.lastWord ?? '';
        this.lastPosition = savedPos;
        if (resolved.recovered) {
          this.recoveryNotice = resolved.recoveryReason ?? 'Recovered reading position.';
        }
      } else {
        this.unitIndex = 0;
      }
    } else {
      this.unitIndex = 0;
      this.activeWordIndex = 0;
      this.activeWordText = '';
    }

    this.state = 'idle';
    this.updateMediaMetadata();
    this.emit();
  }

  detachDocument(): void {
    this.stop();
    void this.sessionTracker.end();
    this.documentRecord = null;
    this.pdfDoc = null;
    this.currentPage = null;
    this.units = [];
    this.state = 'idle';
    this.emit();
  }

  getLastPosition(): ReadingPosition | null {
    return this.lastPosition;
  }

  getCurrentHeadingText(): string | null {
    const h = findCurrentHeading(this.units, this.unitIndex);
    return h ? h.block.text : null;
  }

  getCurrentUnit(): ReadingUnit | null {
    return this.units[this.unitIndex] ?? null;
  }

  getProgressRatio(): number {
    if (!this.documentRecord || this.documentRecord.pageCount <= 0) return 0;
    const pageFrac =
      this.units.length > 0 ? Math.min(1, this.unitIndex / Math.max(1, this.units.length)) : 0;
    return Math.max(0, Math.min(1, (this.pageIndex + pageFrac) / this.documentRecord.pageCount));
  }

  async play(): Promise<void> {
    if (!this.documentRecord || !this.pdfDoc) return;
    if (this.state === 'playing') return;

    this.errorMessage = null;
    const opId = ++this.opCounter;
    this.activeAbort?.abort();
    const controller = new AbortController();
    this.activeAbort = controller;

    // Ensure Kokoro model is loaded before starting loop (shows honest download progress)
    if (this.settings.ttsEngine === 'kokoro') {
      this.state = 'loading';
      this.emit();
      try {
        await this.kokoroEngine.ensureLoaded(this.callbacks.onKokoroProgress);
      } catch (err) {
        if (opId !== this.opCounter || controller.signal.aborted) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Could not load Kokoro-82M neural voice model. Check your connection or switch to Local System Voices.';
        logDiagnostic('error', 'playback', message, err);
        this.state = 'error';
        this.errorMessage = message;
        this.emit();
        return;
      }
      if (opId !== this.opCounter || controller.signal.aborted) return;
    }

    this.sessionTracker.start(this.documentRecord.id, this.pageIndex);
    void this.runReadingLoop(opId, controller.signal);
  }

  pause(): void {
    if (this.state !== 'playing' && this.state !== 'buffering' && this.state !== 'loading') return;
    this.cancelActiveSpeech();
    this.state = 'paused';
    this.callbacks.onTtsSpeakingChange(false);
    void this.persistCurrentNow();
    void this.sessionTracker.pauseAndSave();
    this.emit();
  }

  stop(): void {
    this.cancelActiveSpeech();
    this.state = 'stopped';
    this.callbacks.onTtsSpeakingChange(false);
    void this.persistCurrentNow();
    void this.sessionTracker.pauseAndSave();
    this.emit();
  }

  async resume(): Promise<void> {
    if (this.state === 'playing') return;
    await this.play();
  }

  async togglePlayPause(): Promise<void> {
    if (this.state === 'playing' || this.state === 'buffering' || this.state === 'loading') {
      this.pause();
    } else {
      await this.play();
    }
  }

  private cancelActiveSpeech(): void {
    this.opCounter++;
    this.activeAbort?.abort();
    this.activeAbort = null;
    this.systemEngine.stop();
    this.kokoroEngine.stop();
    this.isLoopRunning = false;
  }

  private async runReadingLoop(opId: number, signal: AbortSignal): Promise<void> {
    if (this.isLoopRunning) return;
    this.isLoopRunning = true;

    try {
      while (!signal.aborted && opId === this.opCounter && this.documentRecord && this.pdfDoc) {
        // Skip empty / scanned pages transparently
        if (this.units.length === 0) {
          if (this.currentPage?.extractionStatus === 'ocr_needed') {
            this.state = 'paused';
            this.errorMessage = `Page ${this.pageIndex + 1} appears to be scanned (no selectable text). Run local OCR or jump to the next text page.`;
            this.emit();
            return;
          }
          if (this.pageIndex + 1 < this.documentRecord.pageCount) {
            await this.goToPageInternal(this.pageIndex + 1, 0, opId);
            continue;
          } else {
            this.state = 'stopped';
            this.emit();
            return;
          }
        }

        if (this.unitIndex >= this.units.length) {
          if (this.pageIndex + 1 < this.documentRecord.pageCount) {
            await this.goToPageInternal(this.pageIndex + 1, 0, opId);
            continue;
          }
          this.state = 'stopped';
          await this.persistCurrentNow();
          this.emit();
          return;
        }

        const unit = this.units[this.unitIndex];
        const engine = this.getEngine();
        const voiceId =
          engine.id === 'kokoro'
            ? this.settings.kokoroVoiceId
            : this.settings.ttsEngine === 'natural'
              ? this.settings.naturalVoiceId
              : this.settings.ttsVoiceId;
        const cacheKey = `${this.documentRecord.id}:${unit.pageIndex}:${unit.unitIndex}:${voiceId}`;

        // Pre-fetch next 2 chunks in background for Kokoro neural TTS
        if (engine.id === 'kokoro' && engine.prefetch) {
          for (let look = 1; look <= 2; look++) {
            const nextUnit = this.units[this.unitIndex + look];
            if (nextUnit) {
              const nextKey = `${this.documentRecord.id}:${nextUnit.pageIndex}:${nextUnit.unitIndex}:${voiceId}`;
              void engine.prefetch(nextUnit.spokenText, voiceId, nextKey);
            }
          }
        }

        this.state = engine.id === 'kokoro' ? 'buffering' : 'playing';
        this.activeWordIndex = unit.sentence.startWordIndex;
        this.activeWordText = unit.sentence.words[0]?.text ?? '';
        this.elapsedSec = 0;
        this.totalSec = unit.estimatedDurationSec / Math.max(0.5, this.settings.speechRate);
        this.precision = engine.id === 'kokoro' ? 'char-proportion' : 'sentence';
        this.emit();

        this.callbacks.onTtsSpeakingChange(true, unit.spokenText);

        let completedNormally = false;
        try {
          await engine.speak(
            {
              text: unit.spokenText,
              voiceId,
              rate: this.settings.speechRate,
              volume: this.settings.volume,
              signal,
              cacheKey,
            },
            {
              onStart: () => {
                if (opId !== this.opCounter || signal.aborted) return;
                this.state = 'playing';
                this.emit();
              },
              onWordBoundary: (info) => {
                if (opId !== this.opCounter || signal.aborted) return;
                this.precision = info.precision;
                this.elapsedSec = info.elapsedSec;
                this.totalSec = info.totalSec;
                const word =
                  info.precision === 'word-boundary'
                    ? mapCharOffsetToWord(unit.sentence, info.charIndex, unit.spokenText.length)
                    : mapAudioTimeToWord(unit.sentence.words, info.elapsedSec, info.totalSec);
                if (word) {
                  this.activeWordIndex = word.index;
                  this.activeWordText = word.text;
                  this.updateSnapshotPosition(unit, word.index, word.startChar, word.text, info.precision, info.elapsedSec);
                  this.persister.schedule(this.lastPosition!, this.getProgressRatio());
                }
                this.emit();
              },
              onEnd: () => {
                completedNormally = true;
              },
            },
          );
        } catch (err) {
          if (opId !== this.opCounter || signal.aborted) return;
          const message = err instanceof Error ? err.message : String(err);
          logDiagnostic('error', 'playback', `TTS error on page ${unit.pageIndex + 1}`, err);
          this.state = 'error';
          this.errorMessage = message;
          this.callbacks.onTtsSpeakingChange(false);
          await this.persistCurrentNow();
          this.emit();
          return;
        }

        if (signal.aborted || opId !== this.opCounter) return;
        this.callbacks.onTtsSpeakingChange(false);

        if (!completedNormally) return;

        // Track completed words in reading session
        this.sessionTracker.recordProgress(unit.pageIndex, unit.sentence.words.length);

        const nextUnit = this.units[this.unitIndex + 1];
        const isParaEnd = !nextUnit || nextUnit.block.id !== unit.block.id;

        this.unitIndex++;
        if (isParaEnd) {
          await this.persistCurrentNow();
          if (this.settings.paragraphPauseMs > 0) {
            await sleepAbortable(this.settings.paragraphPauseMs, signal);
          }
        }
      }
    } finally {
      if (opId === this.opCounter) {
        this.isLoopRunning = false;
      }
    }
  }

  /** Brief spoken confirmation/clarification that doesn't overwrite reading progress. */
  async speakSystemFeedback(message: string): Promise<void> {
    if (!this.settings.spokenFeedbackEnabled || !message.trim()) return;
    const wasPlaying = this.state === 'playing' || this.state === 'buffering';
    if (wasPlaying) this.pause();
    const abort = new AbortController();
    this.callbacks.onTtsSpeakingChange(true, message);
    try {
      await this.systemEngine.speak(
        {
          text: message,
          voiceId: this.settings.ttsVoiceId,
          rate: Math.min(1.3, Math.max(0.95, this.settings.speechRate)),
          volume: this.settings.volume,
          signal: abort.signal,
        },
        {},
      );
    } catch {
      // Non-fatal feedback error
    } finally {
      this.callbacks.onTtsSpeakingChange(false);
    }
  }

  private updateSnapshotPosition(
    unit: ReadingUnit,
    wordIndex: number,
    charOffset: number,
    lastWord: string,
    precision: TrackingPrecision,
    playbackTimestamp?: number,
  ): void {
    if (!this.documentRecord) return;
    this.lastPosition = buildReadingPosition(this.documentRecord.id, {
      pageIndex: unit.pageIndex,
      block: unit.block,
      sentenceIndex: unit.sentence.index,
      wordIndex,
      characterOffset: charOffset,
      precision,
      playbackTimestamp,
      lastWord,
    });
  }

  async persistCurrentNow(): Promise<ReadingPosition | null> {
    if (!this.documentRecord) return null;
    const unit = this.units[Math.min(this.unitIndex, Math.max(0, this.units.length - 1))];
    if (unit) {
      this.updateSnapshotPosition(
        unit,
        this.activeWordIndex,
        unit.sentence.startChar,
        this.activeWordText || unit.sentence.words[0]?.text || '',
        this.precision,
        this.elapsedSec,
      );
    }
    if (!this.lastPosition) return null;
    await persistPositionNow(this.lastPosition, this.getProgressRatio());
    this.lastSavedAt = Date.now();
    this.emit();
    return this.lastPosition;
  }

  private async goToPageInternal(pageIndex: number, unitIdx: number, opId: number): Promise<void> {
    if (!this.documentRecord || !this.pdfDoc) return;
    const clamped = Math.max(0, Math.min(this.documentRecord.pageCount - 1, pageIndex));
    const page = await extractAndCachePage(this.pdfDoc, this.documentRecord.id, clamped, {
      mathToSpeech: this.settings.mathToSpeech,
      tableReadMode: this.settings.tableReadMode,
    });
    if (opId !== this.opCounter) return;
    this.currentPage = page;
    this.pageIndex = page.pageIndex;
    this.units = buildPageReadingUnits(page, {
      skipHeadersFooters: this.settings.skipHeadersFooters,
      mathToSpeech: this.settings.mathToSpeech,
      tableReadMode: this.settings.tableReadMode,
    });
    this.unitIndex = Math.max(0, Math.min(Math.max(0, this.units.length - 1), unitIdx));
    this.activeWordIndex = this.units[this.unitIndex]?.sentence.startWordIndex ?? 0;
    this.activeWordText = this.units[this.unitIndex]?.sentence.words[0]?.text ?? '';
    this.callbacks.onPageChanged(page);
    this.updateMediaMetadata();
    this.emit();
  }

  async jumpToPage(pageIndex: number, autoPlay = false, unitIdx = 0): Promise<void> {
    if (!this.documentRecord || !this.pdfDoc) return;
    const wasPlaying = this.state === 'playing' || this.state === 'buffering';
    this.cancelActiveSpeech();
    this.state = 'seeking';
    this.emit();

    const opId = this.opCounter;
    await this.goToPageInternal(pageIndex, unitIdx, opId);
    await this.persistCurrentNow();

    if (autoPlay || wasPlaying) {
      await this.play();
    } else {
      this.state = 'paused';
      this.emit();
    }
  }

  async jumpToUnit(unitIdx: number, autoPlay = true): Promise<void> {
    const wasPlaying = this.state === 'playing' || this.state === 'buffering';
    this.cancelActiveSpeech();
    this.unitIndex = Math.max(0, Math.min(Math.max(0, this.units.length - 1), unitIdx));
    const unit = this.units[this.unitIndex];
    if (unit) {
      this.activeWordIndex = unit.sentence.startWordIndex;
      this.activeWordText = unit.sentence.words[0]?.text ?? '';
    }
    await this.persistCurrentNow();
    if (autoPlay || wasPlaying) {
      await this.play();
    } else {
      this.state = 'paused';
      this.emit();
    }
  }

  async jumpToBlockId(blockId: string, sentenceIndex = 0, autoPlay = true): Promise<void> {
    const idx = this.units.findIndex(
      (u) => u.block.id === blockId && (sentenceIndex === 0 || u.sentence.index === sentenceIndex),
    );
    if (idx >= 0) {
      await this.jumpToUnit(idx, autoPlay);
    }
  }

  async jumpToPosition(pos: ReadingPosition, autoPlay = false): Promise<void> {
    if (!this.documentRecord || !this.pdfDoc) return;
    const wasPlaying = this.state === 'playing' || this.state === 'buffering';
    this.cancelActiveSpeech();
    const opId = this.opCounter;
    const page = await extractAndCachePage(this.pdfDoc, this.documentRecord.id, pos.pageIndex, {
      mathToSpeech: this.settings.mathToSpeech,
      tableReadMode: this.settings.tableReadMode,
    });
    if (opId !== this.opCounter) return;
    this.currentPage = page;
    this.pageIndex = page.pageIndex;
    this.units = buildPageReadingUnits(page, {
      skipHeadersFooters: this.settings.skipHeadersFooters,
      mathToSpeech: this.settings.mathToSpeech,
      tableReadMode: this.settings.tableReadMode,
    });
    const resolved = resolvePositionOnPage(pos, page, this.settings.skipHeadersFooters);
    const idx = resolved
      ? this.units.findIndex((u) => u.block.id === resolved.block.id && u.sentence.index === resolved.sentenceIndex)
      : 0;
    this.unitIndex = idx >= 0 ? idx : 0;
    this.activeWordIndex = resolved?.wordIndex ?? 0;
    this.callbacks.onPageChanged(page);
    await this.persistCurrentNow();
    if (autoPlay || wasPlaying) {
      await this.play();
    } else {
      this.state = 'paused';
      this.emit();
    }
  }

  async stepSentence(delta: -1 | 1): Promise<void> {
    if (!this.documentRecord) return;
    const next = this.unitIndex + delta;
    if (next < 0) {
      if (this.pageIndex > 0) await this.jumpToPage(this.pageIndex - 1, this.state === 'playing', 9999);
      else await this.jumpToUnit(0, this.state === 'playing');
      return;
    }
    if (next >= this.units.length) {
      if (this.pageIndex + 1 < this.documentRecord.pageCount) {
        await this.jumpToPage(this.pageIndex + 1, this.state === 'playing', 0);
      }
      return;
    }
    await this.jumpToUnit(next, this.state === 'playing' || this.state === 'buffering');
  }

  async stepParagraphNav(delta: -1 | 1): Promise<void> {
    if (!this.documentRecord) return;
    const { targetIndex, pageDelta } = stepParagraph(this.units, this.unitIndex, delta);
    if (pageDelta === -1 && this.pageIndex > 0) {
      await this.jumpToPage(this.pageIndex - 1, this.state === 'playing', 9999);
    } else if (pageDelta === 1 && this.pageIndex + 1 < this.documentRecord.pageCount) {
      await this.jumpToPage(this.pageIndex + 1, this.state === 'playing', 0);
    } else {
      await this.jumpToUnit(targetIndex, this.state === 'playing' || this.state === 'buffering');
    }
  }

  async seekBySeconds(deltaSeconds: number): Promise<void> {
    if (!this.documentRecord) return;
    const { targetIndex, pageDelta } = stepUnitsBySeconds(
      this.units,
      this.unitIndex,
      deltaSeconds,
      this.settings.speechRate,
    );
    if (pageDelta === -1 && this.pageIndex > 0) {
      await this.jumpToPage(this.pageIndex - 1, this.state === 'playing', 9999);
    } else if (pageDelta === 1 && this.pageIndex + 1 < this.documentRecord.pageCount) {
      await this.jumpToPage(this.pageIndex + 1, this.state === 'playing', 0);
    } else {
      await this.jumpToUnit(targetIndex, this.state === 'playing' || this.state === 'buffering');
    }
  }

  async repeatSentence(): Promise<void> {
    await this.jumpToUnit(this.unitIndex, true);
  }

  async repeatParagraph(): Promise<void> {
    const current = this.units[this.unitIndex];
    if (!current) return;
    const startIdx = this.units.findIndex((u) => u.block.id === current.block.id);
    await this.jumpToUnit(Math.max(0, startIdx), true);
  }

  async skipToNextSection(): Promise<boolean> {
    const idx = findNextSectionIndex(this.units, this.unitIndex);
    if (idx !== null) {
      await this.jumpToUnit(idx, true);
      return true;
    }
    if (this.documentRecord && this.pageIndex + 1 < this.documentRecord.pageCount) {
      await this.jumpToPage(this.pageIndex + 1, true, 0);
      return true;
    }
    return false;
  }

  refreshPage(page: DocumentPageRecord): void {
    if (this.currentPage?.pageIndex !== page.pageIndex) return;
    this.currentPage = page;
    this.units = buildPageReadingUnits(page, {
      skipHeadersFooters: this.settings.skipHeadersFooters,
      mathToSpeech: this.settings.mathToSpeech,
      tableReadMode: this.settings.tableReadMode,
    });
    this.unitIndex = Math.min(this.unitIndex, Math.max(0, this.units.length - 1));
    this.emit();
  }

  private emit(): void {
    const snap: PlaybackSnapshot = {
      state: this.state,
      documentId: this.documentRecord?.id ?? null,
      pageIndex: this.pageIndex,
      unitIndex: this.unitIndex,
      totalUnitsOnPage: this.units.length,
      currentUnit: this.units[this.unitIndex] ?? null,
      activeWordIndex: this.activeWordIndex,
      activeWordText: this.activeWordText,
      precision: this.precision,
      elapsedSec: this.elapsedSec,
      totalSec: this.totalSec,
      progressRatio: this.getProgressRatio(),
      errorMessage: this.errorMessage,
      recoveryNotice: this.recoveryNotice,
      lastSavedAt: this.lastSavedAt,
    };
    this.callbacks.onSnapshot(snap);
    this.updateMediaPlaybackState();
  }

  private wireMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => void this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('stop', () => this.stop());
      navigator.mediaSession.setActionHandler('previoustrack', () => void this.stepParagraphNav(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => void this.stepParagraphNav(1));
      navigator.mediaSession.setActionHandler('seekbackward', () =>
        void this.seekBySeconds(-this.settings.rewindShortSeconds),
      );
      navigator.mediaSession.setActionHandler('seekforward', () =>
        void this.seekBySeconds(this.settings.rewindShortSeconds),
      );
    } catch {
      // Some browsers restrict unsupported MediaSession actions
    }
  }

  private updateMediaMetadata(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !this.documentRecord) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.documentRecord.title,
        artist: 'EyeGiveUp PDF Reader',
        album: `Page ${this.pageIndex + 1} of ${this.documentRecord.pageCount}`,
      });
    } catch {
      // Ignore environments without MediaMetadata
    }
  }

  private updateMediaPlaybackState(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState =
        this.state === 'playing' || this.state === 'buffering'
          ? 'playing'
          : this.state === 'paused'
            ? 'paused'
            : 'none';
    } catch {
      // ignore
    }
  }

  dispose(): void {
    this.cancelActiveSpeech();
    this.persister.dispose();
    this.kokoroEngine.unload();
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
