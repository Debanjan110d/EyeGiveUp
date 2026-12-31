import { create } from 'zustand';
import {
  db,
  deleteDocumentCascade,
  getStorageStatus,
  loadAllSettings,
  requestPersistentStorage,
  saveSetting,
  type StorageStatus,
} from '../modules/offline-storage/db';
import { logDiagnostic } from '../modules/offline-storage/logger';
import {
  importPdfFile,
  loadPdfDocumentProxy,
  disposePdfDocument,
} from '../modules/pdf-engine/pdfEngine';
import { extractAndCachePage, runLocalOcrOnPage } from '../modules/text-extraction/extractor';
import {
  PlaybackController,
  type PlaybackSnapshot,
} from '../modules/playback-controller/playbackController';
import { VoiceController } from '../modules/speech-recognition/voiceController';
import {
  describeCommand,
  type ParsedCommand,
} from '../modules/command-interpreter/commandInterpreter';
import {
  createBookmark,
  deleteBookmark,
  listBookmarks,
  updateBookmark,
} from '../modules/bookmarks/bookmarks';
import { listReadingHistory, clearReadingHistory } from '../modules/history/history';
import { findPositionBySelection, loadSavedPosition } from '../modules/position-tracker/positionTracker';
import { DEFAULT_MODEL_PACKS, KOKORO_VOICES, type VoiceInfo } from '../modules/speech-engine/types';
import { clampSpeed } from '../modules/accessibility/helpers';
import { LocalOnlySyncAdapter } from '../modules/synchronization/syncAdapter';
import {
  fetchMyProfile,
  getSupabaseClient,
  isAuthConfigured,
  syncDocumentProgressToCloud,
  type ProfileRow,
  type User,
} from '../modules/auth/supabaseClient';
import {
  incrementGuestTrialUse,
  loadGuestTrialState,
  MAX_GUEST_USES,
} from '../modules/auth/guestLimit';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type BookmarkRecord,
  type DocumentPageRecord,
  type DocumentRecord,
  type MicStatus,
  type ModelPackRecord,
  type ReadingSessionRecord,
} from '../modules/types';

export type ActiveView = 'reader' | 'library' | 'bookmarks' | 'history' | 'settings';

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

export interface CommandLogEntry {
  id: string;
  timestamp: number;
  transcript: string;
  action: string;
  suppressedByEcho: boolean;
  intent: string;
}

interface AppState {
  initialized: boolean;
  online: boolean;
  activeView: ActiveView;
  distractionFree: boolean;
  sidebarOpen: boolean;

  settings: AppSettings;
  storageStatus: StorageStatus;
  documents: DocumentRecord[];
  activeDocument: DocumentRecord | null;
  activePdfProxy: PDFDocumentProxy | null;
  activePage: DocumentPageRecord | null;
  bookmarks: BookmarkRecord[];
  history: ReadingSessionRecord[];
  modelPacks: ModelPackRecord[];
  systemVoices: VoiceInfo[];
  naturalVoices: VoiceInfo[];
  kokoroVoices: VoiceInfo[];

  playback: PlaybackSnapshot;
  micStatus: MicStatus;
  micStatusDetail: string;
  audioLevel: number;
  modelDownload: { packId: string; ratio: number; status: string } | null;
  modelDownloads: Record<string, { ratio: number; status: string }>;
  ocrProgress: { pageIndex: number; ratio: number; status: string } | null;
  commandLog: CommandLogEntry[];
  toasts: ToastMessage[];
  liveAnnouncement: string;
  selectedText: string;

  authUser: User | null;
  authProfile: ProfileRow | null;
  authModalOpen: boolean;
  authGateRequired: boolean;
  guestUsesUsed: number;
  guestUsesMax: number;

  // Actions
  init: () => Promise<void>;
  setActiveView: (view: ActiveView) => void;
  setAuthModalOpen: (open: boolean) => void;
  setAuthState: (user: User | null, profile: ProfileRow | null) => void;
  syncProgressToCloud: () => Promise<void>;
  setDistractionFree: (enabled: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  updateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
  refreshStorageStatus: () => Promise<void>;
  refreshVoices: () => void;
  refreshLibrary: () => Promise<void>;

  importFiles: (files: FileList | File[]) => Promise<void>;
  openDocument: (documentId: string, options?: { autoJumpPage?: number }) => Promise<void>;
  renameDocument: (documentId: string, title: string) => Promise<void>;
  setDocumentCollection: (documentId: string, collection: string) => Promise<void>;
  removeDocument: (documentId: string, keepProgress?: boolean) => Promise<void>;

  navigateToPage: (pageIndex: number, autoPlay?: boolean) => Promise<void>;
  startFromBlock: (blockId: string, sentenceIndex?: number) => Promise<void>;
  startFromSelection: (text?: string) => Promise<void>;
  setSelectedText: (text: string) => void;
  runOcrOnCurrentPage: () => Promise<void>;

  play: () => Promise<void>;
  pause: () => void;
  stop: () => void;
  togglePlayPause: () => Promise<void>;
  setSpeed: (speed: number) => Promise<void>;
  seekSeconds: (delta: number) => Promise<void>;
  stepSentence: (delta: -1 | 1) => Promise<void>;
  stepParagraph: (delta: -1 | 1) => Promise<void>;
  repeatSentence: () => Promise<void>;
  repeatParagraph: () => Promise<void>;

  addBookmarkHere: (title?: string, note?: string) => Promise<void>;
  editBookmark: (id: string, changes: Partial<Pick<BookmarkRecord, 'title' | 'note'>>) => Promise<void>;
  removeBookmark: (id: string) => Promise<void>;
  jumpToBookmark: (bm: BookmarkRecord) => Promise<void>;
  clearHistory: () => Promise<void>;

  toggleMic: () => Promise<void>;
  setPushToTalkHeld: (held: boolean) => void;
  downloadModelPack: (packId: string) => Promise<void>;
  deleteModelPack: (packId: string) => Promise<void>;
  previewVoice: (voiceId: string, engine: 'system' | 'natural' | 'kokoro') => Promise<void>;
  executeVoiceCommand: (cmd: ParsedCommand, rawTranscript?: string) => Promise<void>;

  addToast: (tone: ToastMessage['tone'], text: string) => void;
  dismissToast: (id: string) => void;
}

const INITIAL_PLAYBACK: PlaybackSnapshot = {
  state: 'idle',
  documentId: null,
  pageIndex: 0,
  unitIndex: 0,
  totalUnitsOnPage: 0,
  currentUnit: null,
  activeWordIndex: 0,
  activeWordText: '',
  precision: 'sentence',
  elapsedSec: 0,
  totalSec: 0,
  progressRatio: 0,
  errorMessage: null,
  recoveryNotice: null,
  lastSavedAt: null,
};

let playbackCtrl: PlaybackController | null = null;
let voiceCtrl: VoiceController | null = null;
export const syncAdapter = new LocalOnlySyncAdapter();

function applyThemeToDom(settings: AppSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', settings.theme === 'dark');
  root.classList.toggle('light', settings.theme === 'light');
  root.classList.toggle('high-contrast', settings.highContrast);
  root.style.setProperty('--reader-font-scale', String(settings.fontScale));

  const palettes: Record<AppSettings['highlightColor'], { p: string; s: string; w: string; wi: string }> = {
    red: {
      p: settings.theme === 'dark' ? 'rgba(255, 61, 10, 0.16)' : 'rgba(255, 61, 10, 0.14)',
      s: settings.theme === 'dark' ? 'rgba(255, 61, 10, 0.30)' : 'rgba(255, 61, 10, 0.26)',
      w: '#FF3D0A',
      wi: '#FFFFFF',
    },
    steel: {
      p: settings.theme === 'dark' ? 'rgba(27, 43, 75, 0.55)' : 'rgba(27, 43, 75, 0.16)',
      s: settings.theme === 'dark' ? 'rgba(40, 62, 106, 0.78)' : 'rgba(27, 43, 75, 0.28)',
      w: '#1B2B4B',
      wi: '#FFFFFF',
    },
    slate: {
      p: settings.theme === 'dark' ? 'rgba(168, 173, 183, 0.16)' : 'rgba(168, 173, 183, 0.25)',
      s: settings.theme === 'dark' ? 'rgba(168, 173, 183, 0.30)' : 'rgba(168, 173, 183, 0.42)',
      w: '#A8ADB7',
      wi: '#150B1B',
    },
    white: {
      p: settings.theme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(21, 11, 27, 0.12)',
      s: settings.theme === 'dark' ? 'rgba(255, 255, 255, 0.26)' : 'rgba(21, 11, 27, 0.22)',
      w: settings.theme === 'dark' ? '#FFFFFF' : '#150B1B',
      wi: settings.theme === 'dark' ? '#150B1B' : '#FFFFFF',
    },
  };
  const pal = palettes[settings.highlightColor] ?? palettes.red;
  root.style.setProperty('--highlight-paragraph', pal.p);
  root.style.setProperty('--highlight-sentence', pal.s);
  root.style.setProperty('--highlight-word', pal.w);
  root.style.setProperty('--highlight-word-ink', pal.wi);
}

async function seedDefaultModelPacks(): Promise<ModelPackRecord[]> {
  const existing = await db.modelPacks.toArray();
  const byId = new Map(existing.map((m) => [m.id, m]));
  const merged: ModelPackRecord[] = [];
  for (const def of DEFAULT_MODEL_PACKS) {
    const prev = byId.get(def.id);
    if (prev) {
      merged.push({ ...def, status: prev.status, installedAt: prev.installedAt, errorMessage: prev.errorMessage });
    } else {
      await db.modelPacks.put(def);
      merged.push(def);
    }
  }
  return merged;
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  activeView: 'library',
  distractionFree: false,
  sidebarOpen: true,

  settings: DEFAULT_SETTINGS,
  storageStatus: { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 },
  documents: [],
  activeDocument: null,
  activePdfProxy: null,
  activePage: null,
  bookmarks: [],
  history: [],
  modelPacks: DEFAULT_MODEL_PACKS,
  systemVoices: [],
  naturalVoices: [],
  kokoroVoices: KOKORO_VOICES,

  playback: INITIAL_PLAYBACK,
  micStatus: 'off',
  micStatusDetail: '',
  audioLevel: 0,
  modelDownload: null,
  modelDownloads: {},
  ocrProgress: null,
  commandLog: [],
  toasts: [],
  liveAnnouncement: '',
  selectedText: '',

  authUser: null,
  authProfile: null,
  authModalOpen: false,
  authGateRequired: false,
  guestUsesUsed: 0,
  guestUsesMax: MAX_GUEST_USES,

  init: async () => {
    if (get().initialized) return;

    const settings = await loadAllSettings();
    applyThemeToDom(settings);

    const [storageStatus, documents, bookmarks, history, modelPacks, trialState] = await Promise.all([
      requestPersistentStorage(),
      db.documents.orderBy('lastOpenedAt').reverse().toArray(),
      listBookmarks(),
      listReadingHistory(50),
      seedDefaultModelPacks(),
      loadGuestTrialState(),
    ]);

    playbackCtrl = new PlaybackController(settings, {
      onSnapshot: (snap) => {
        set({ playback: snap });
        // Update local library progress preview silently
        const activeDoc = get().activeDocument;
        if (activeDoc && snap.documentId === activeDoc.id) {
          set((s) => ({
            activeDocument: s.activeDocument
              ? { ...s.activeDocument, lastPageIndex: snap.pageIndex, progressRatio: snap.progressRatio }
              : null,
          }));
        }
      },
      onPageChanged: (page) => {
        set({ activePage: page });
      },
      onTtsSpeakingChange: (speaking, text) => {
        voiceCtrl?.notifyTtsSpeaking(speaking, text);
      },
      onKokoroProgress: (p) => {
        set((s) => {
          const next = { ...s.modelDownloads };
          if (p.ratio >= 1) delete next['kokoro-82m-q8'];
          else next['kokoro-82m-q8'] = { ratio: p.ratio, status: p.status };
          return {
            modelDownloads: next,
            modelDownload: p.ratio >= 1 ? null : { packId: 'kokoro-82m-q8', ratio: p.ratio, status: p.status },
          };
        });
      },
    });

    voiceCtrl = new VoiceController(
      {
        engine: settings.asrEngine,
        whisperModelId: settings.whisperModelId,
        listeningMode: settings.listeningMode,
        bargeInEnabled: settings.bargeInEnabled,
        echoGuardEnabled: settings.echoGuardEnabled,
        vadSensitivity: settings.vadSensitivity,
      },
      {
        onStatusChange: (micStatus, detail) =>
          set({ micStatus, micStatusDetail: detail ?? '' }),
        onDownloadProgress: (ratio, status) => {
          const packId = get().settings.whisperModelId.includes('base') ? 'whisper-base-en' : 'whisper-tiny-en';
          set((s) => {
            const next = { ...s.modelDownloads };
            if (ratio >= 1) delete next[packId];
            else next[packId] = { ratio, status };
            return {
              modelDownloads: next,
              modelDownload: ratio >= 1 ? null : { packId, ratio, status },
            };
          });
        },
        onAudioLevel: (audioLevel) => set({ audioLevel }),
        onBargeInDetected: () => {
          // Immediately pause TTS slightly while we decode whether the user said a command
          if (get().playback.state === 'playing' && get().settings.bargeInEnabled) {
            playbackCtrl?.pause();
            set({ liveAnnouncement: 'Paused for voice command' });
          }
        },
        onTranscript: (transcript, command, suppressedByEcho) => {
          const entry: CommandLogEntry = {
            id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            transcript,
            action: suppressedByEcho ? 'Ignored (TTS echo)' : describeCommand(command),
            suppressedByEcho,
            intent: command.intent,
          };
          set((s) => ({ commandLog: [entry, ...s.commandLog].slice(0, 40) }));

          if (!suppressedByEcho) {
            void get().executeVoiceCommand(command, transcript);
          }
        },
        onError: (msg) => get().addToast('error', msg),
      },
    );

    const refreshVoices = () => {
      const voices = playbackCtrl?.systemEngine.listVoices(get().settings.allowOnlineVoices) ?? [];
      const natural = playbackCtrl?.systemEngine.listNaturalVoices() ?? [];
      set({ systemVoices: voices, naturalVoices: natural });
    };
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
    }

    // Track online/offline status accurately
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => set({ online: true }));
      window.addEventListener('offline', () => set({ online: false }));
      // Flush progress before tab closes / page hides (crash-safe)
      window.addEventListener('pagehide', () => {
        void playbackCtrl?.persistCurrentNow();
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          void playbackCtrl?.persistCurrentNow();
        }
      });
    }

    // Restore optional Supabase session silently (never blocks offline launch)
    const sb = getSupabaseClient();
    let initialUser: User | null = null;
    if (sb) {
      try {
        const { data } = await sb.auth.getSession();
        initialUser = data.session?.user ?? null;
        if (initialUser) {
          const p = await fetchMyProfile(initialUser.id);
          set({ authUser: initialUser, authProfile: p, authGateRequired: false });
        }
      } catch {
        // Offline / unreachable — continue locally
      }
      sb.auth.onAuthStateChange((_event, session) => {
        const u = session?.user ?? null;
        if (!u) {
          const exhausted = get().guestUsesUsed >= get().guestUsesMax;
          set({
            authUser: null,
            authProfile: null,
            authGateRequired: isAuthConfigured && exhausted,
            authModalOpen: isAuthConfigured && exhausted,
          });
        } else {
          void fetchMyProfile(u.id).then((p) =>
            set({ authUser: u, authProfile: p, authGateRequired: false, authModalOpen: false }),
          );
        }
      });
    }

    const lockNow = isAuthConfigured && !initialUser && trialState.exhausted;

    set({
      initialized: true,
      settings,
      storageStatus,
      documents,
      bookmarks,
      history,
      modelPacks,
      guestUsesUsed: trialState.used,
      guestUsesMax: trialState.max,
      authGateRequired: lockNow,
      authModalOpen: lockNow,
      distractionFree: settings.distractionFreeDefault,
      activeView: documents.length > 0 ? 'reader' : 'library',
    });

    // Automatically restore the most recently opened document if available
    if (documents.length > 0) {
      await get().openDocument(documents[0].id);
    }
  },

  setActiveView: (activeView) => set({ activeView }),
  setAuthModalOpen: (authModalOpen) => {
    // Do not allow dismissing modal when guest trial limit is exhausted and user is signed out.
    if (!authModalOpen && get().authGateRequired && !get().authUser) return;
    set({ authModalOpen });
  },
  setAuthState: (authUser, authProfile) => {
    if (authUser) {
      set({ authUser, authProfile, authGateRequired: false });
    } else {
      const exhausted = get().guestUsesUsed >= get().guestUsesMax;
      set({
        authUser: null,
        authProfile: null,
        authGateRequired: isAuthConfigured && exhausted,
        authModalOpen: isAuthConfigured && exhausted,
      });
    }
  },
  syncProgressToCloud: async () => {
    const user = get().authUser;
    const docs = get().documents;
    if (!user) {
      get().addToast('warning', 'Sign in first to sync reading progress metadata.');
      return;
    }
    if (docs.length === 0) {
      get().addToast('info', 'No local documents to sync yet.');
      return;
    }
    let synced = 0;
    for (const d of docs) {
      const res = await syncDocumentProgressToCloud(user.id, {
        documentFingerprint: d.fingerprint,
        title: d.title,
        pageIndex: d.lastPageIndex,
        pageCount: d.pageCount,
        progressRatio: d.progressRatio,
      });
      if (res.ok) synced++;
    }
    if (synced > 0) {
      get().addToast('success', `Synced progress metadata for ${synced} document(s). PDFs remain local.`);
    } else {
      get().addToast('error', 'Could not sync progress right now. Check your internet connection.');
    }
  },
  setDistractionFree: (distractionFree) => set({ distractionFree }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

  updateSetting: async (key, value) => {
    const next = { ...get().settings, [key]: value } as AppSettings;
    set({ settings: next });
    applyThemeToDom(next);
    playbackCtrl?.updateSettings({ [key]: value });
    voiceCtrl?.updateConfig({
      engine: next.asrEngine,
      whisperModelId: next.whisperModelId,
      listeningMode: next.listeningMode,
      bargeInEnabled: next.bargeInEnabled,
      echoGuardEnabled: next.echoGuardEnabled,
      vadSensitivity: next.vadSensitivity,
    });
    if (key === 'allowOnlineVoices') {
      get().refreshVoices();
    }
    await saveSetting(key, value);
  },

  refreshStorageStatus: async () => {
    const storageStatus = await getStorageStatus();
    set({ storageStatus });
  },

  refreshVoices: () => {
    const voices = playbackCtrl?.systemEngine.listVoices(get().settings.allowOnlineVoices) ?? [];
    const natural = playbackCtrl?.systemEngine.listNaturalVoices() ?? [];
    set({ systemVoices: voices, naturalVoices: natural });
  },

  refreshLibrary: async () => {
    const [documents, bookmarks, history] = await Promise.all([
      db.documents.orderBy('lastOpenedAt').reverse().toArray(),
      listBookmarks(),
      listReadingHistory(50),
    ]);
    set({ documents, bookmarks, history });
  },

  importFiles: async (fileList) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    // Enforce free 2-use guest trial before importing a PDF when signed out
    if (isAuthConfigured && !get().authUser) {
      const cur = await loadGuestTrialState();
      if (cur.exhausted) {
        set({ guestUsesUsed: cur.used, authGateRequired: true, authModalOpen: true });
        get().addToast('warning', 'Free guest tries used (2/2). Create a free account or sign in to continue.');
        return;
      }
      const next = await incrementGuestTrialUse();
      set({ guestUsesUsed: next.used });
      if (next.remaining === 1) {
        get().addToast('info', 'Guest trial: 1 free use remaining. Sign up free anytime for unlimited reading.');
      } else if (next.remaining === 0) {
        get().addToast('warning', 'Using your final free guest try (2/2). Sign in or sign up free to keep reading afterward.');
      }
    }

    let lastOpenedId: string | null = null;
    for (const file of files) {
      try {
        const res = await importPdfFile(file);
        lastOpenedId = res.document.id;
        if (res.isNew) {
          get().addToast('success', `Imported "${res.document.title}" (${res.document.pageCount} pages).`);
        } else {
          get().addToast('info', `"${res.document.title}" is already in your library — resumed saved progress.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to import ${file.name}`;
        logDiagnostic('error', 'import', msg, err);
        get().addToast('error', msg);
      }
    }

    await get().refreshLibrary();
    await get().refreshStorageStatus();
    if (lastOpenedId) {
      await get().openDocument(lastOpenedId);
      set({ activeView: 'reader' });
    }
  },

  openDocument: async (documentId, options) => {
    try {
      const doc = await db.documents.get(documentId);
      if (!doc) {
        get().addToast('error', 'Document record not found in local database.');
        return;
      }

      const [proxy, savedPos] = await Promise.all([
        loadPdfDocumentProxy(documentId),
        loadSavedPosition(documentId),
      ]);

      const startPageIndex = Math.max(
        0,
        Math.min(
          doc.pageCount - 1,
          options?.autoJumpPage ?? savedPos?.pageIndex ?? doc.lastPageIndex ?? 0,
        ),
      );

      const pageRecord = await extractAndCachePage(proxy, documentId, startPageIndex, {
        mathToSpeech: get().settings.mathToSpeech,
        tableReadMode: get().settings.tableReadMode,
      });

      const updatedDoc: DocumentRecord = { ...doc, lastOpenedAt: Date.now() };
      await db.documents.put(updatedDoc);

      playbackCtrl?.attachDocument(updatedDoc, proxy, pageRecord, savedPos);

      const bookmarks = await listBookmarks(documentId);
      set({
        activeDocument: updatedDoc,
        activePdfProxy: proxy,
        activePage: pageRecord,
        bookmarks,
        activeView: 'reader',
        liveAnnouncement: `Opened ${updatedDoc.title}, page ${startPageIndex + 1} of ${updatedDoc.pageCount}`,
      });

      if (pageRecord.extractionStatus === 'ocr_needed') {
        get().addToast(
          'warning',
          `Page ${startPageIndex + 1} appears to be scanned. Use "Run OCR" to extract text locally.`,
        );
      }

      await get().refreshLibrary();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open PDF document.';
      logDiagnostic('error', 'reader', msg, err);
      get().addToast('error', msg);
    }
  },

  renameDocument: async (documentId, title) => {
    const clean = title.trim();
    if (!clean) return;
    await db.documents.update(documentId, { title: clean });
    if (get().activeDocument?.id === documentId) {
      set((s) => ({
        activeDocument: s.activeDocument ? { ...s.activeDocument, title: clean } : null,
      }));
    }
    await get().refreshLibrary();
  },

  setDocumentCollection: async (documentId, collection) => {
    await db.documents.update(documentId, { collection: collection.trim() || 'General' });
    await get().refreshLibrary();
  },

  removeDocument: async (documentId, keepProgress = false) => {
    if (get().activeDocument?.id === documentId) {
      playbackCtrl?.detachDocument();
      await disposePdfDocument(documentId);
      set({ activeDocument: null, activePdfProxy: null, activePage: null, activeView: 'library' });
    }
    await deleteDocumentCascade(documentId, { keepProgress });
    await get().refreshLibrary();
    await get().refreshStorageStatus();
    get().addToast('info', keepProgress ? 'PDF file removed; progress & bookmarks kept.' : 'Document and progress deleted.');
  },

  navigateToPage: async (pageIndex, autoPlay = false) => {
    await playbackCtrl?.jumpToPage(pageIndex, autoPlay, 0);
  },

  startFromBlock: async (blockId, sentenceIndex = 0) => {
    await playbackCtrl?.jumpToBlockId(blockId, sentenceIndex, true);
  },

  startFromSelection: async (explicitText) => {
    const text = (explicitText ?? get().selectedText ?? window.getSelection()?.toString() ?? '').trim();
    const page = get().activePage;
    if (!text || !page) {
      get().addToast('warning', 'Select a sentence or phrase on the page first.');
      return;
    }
    const resolved = findPositionBySelection(page, text, get().settings.skipHeadersFooters);
    if (!resolved) {
      get().addToast('warning', 'Could not match the selected text to a readable paragraph on this page.');
      return;
    }
    await playbackCtrl?.jumpToBlockId(resolved.block.id, resolved.sentenceIndex, true);
    set({ selectedText: '' });
  },

  setSelectedText: (selectedText) => set({ selectedText }),

  runOcrOnCurrentPage: async () => {
    const doc = get().activeDocument;
    const proxy = get().activePdfProxy;
    const page = get().activePage;
    if (!doc || !proxy || !page) return;

    try {
      const result = await runLocalOcrOnPage(proxy, doc.id, page.pageIndex, (prog) => {
        set({ ocrProgress: prog });
      });
      set({ activePage: result, ocrProgress: null });
      playbackCtrl?.refreshPage(result);

      if ((result.ocrConfidence ?? 0) < 70) {
        get().addToast(
          'warning',
          `OCR finished with low confidence (${result.ocrConfidence}%). Review text carefully.`,
        );
      } else {
        get().addToast('success', `OCR completed (${result.ocrConfidence}% confidence).`);
      }

      // Mark Tesseract pack installed once used offline
      await db.modelPacks.update('tesseract-eng', { status: 'installed', installedAt: Date.now() });
      set({ modelPacks: await seedDefaultModelPacks() });
    } catch (err) {
      set({ ocrProgress: null });
      const msg = err instanceof Error ? err.message : 'Local OCR failed.';
      logDiagnostic('error', 'ocr', msg, err);
      get().addToast('error', msg);
    }
  },

  play: async () => {
    // Enforce free 2-use guest trial on playback start when signed out
    if (isAuthConfigured && !get().authUser) {
      const cur = await loadGuestTrialState();
      if (cur.exhausted) {
        set({ guestUsesUsed: cur.used, authGateRequired: true, authModalOpen: true });
        get().addToast('warning', 'Your 2 free guest tries are used. Sign in or create a free account to continue.');
        return;
      }
      const next = await incrementGuestTrialUse();
      set({ guestUsesUsed: next.used });
      if (next.remaining === 0) {
        get().addToast('warning', 'Final free guest try active (2/2). Sign in or sign up free for unlimited reading.');
      }
    }
    await playbackCtrl?.play();
  },

  pause: () => playbackCtrl?.pause(),
  stop: () => playbackCtrl?.stop(),
  togglePlayPause: async () => {
    await playbackCtrl?.togglePlayPause();
  },

  setSpeed: async (speed) => {
    const clamped = clampSpeed(speed);
    await get().updateSetting('speechRate', clamped);
    set({ liveAnnouncement: `Speech speed set to ${clamped}x` });
  },

  seekSeconds: async (delta) => {
    await playbackCtrl?.seekBySeconds(delta);
  },

  stepSentence: async (delta) => {
    await playbackCtrl?.stepSentence(delta);
  },

  stepParagraph: async (delta) => {
    await playbackCtrl?.stepParagraphNav(delta);
  },

  repeatSentence: async () => {
    await playbackCtrl?.repeatSentence();
  },

  repeatParagraph: async () => {
    await playbackCtrl?.repeatParagraph();
  },

  addBookmarkHere: async (title, note = '') => {
    const doc = get().activeDocument;
    if (!doc || !playbackCtrl) return;
    const pos = await playbackCtrl.persistCurrentNow();
    if (!pos) return;
    const excerpt = playbackCtrl.getCurrentUnit()?.sentence.text ?? `Page ${pos.pageIndex + 1}`;
    const bm = await createBookmark(doc.id, pos, excerpt, title, note);
    const bookmarks = await listBookmarks(doc.id);
    set({ bookmarks });
    get().addToast('success', `Bookmarked: ${bm.title}`);
  },

  editBookmark: async (id, changes) => {
    await updateBookmark(id, changes);
    await get().refreshLibrary();
  },

  removeBookmark: async (id) => {
    await deleteBookmark(id);
    await get().refreshLibrary();
    get().addToast('info', 'Bookmark deleted.');
  },

  jumpToBookmark: async (bm) => {
    if (get().activeDocument?.id !== bm.documentId) {
      await get().openDocument(bm.documentId, { autoJumpPage: bm.position.pageIndex });
    }
    await playbackCtrl?.jumpToPosition(bm.position, false);
    set({ activeView: 'reader' });
  },

  clearHistory: async () => {
    await clearReadingHistory();
    set({ history: [] });
    get().addToast('info', 'Reading history cleared.');
  },

  toggleMic: async () => {
    if (!voiceCtrl) return;
    if (voiceCtrl.isListening()) {
      voiceCtrl.stop();
    } else {
      await voiceCtrl.start();
    }
  },

  setPushToTalkHeld: (held) => {
    voiceCtrl?.setPushToTalkHeld(held);
  },

  downloadModelPack: async (packId) => {
    const setPackProgress = (ratio: number, status: string) => {
      set((s) => {
        const prev = s.modelDownloads[packId];
        // Skip redundant sub-percent re-renders to keep progress bars silky smooth
        if (prev && prev.status === status && Math.abs(prev.ratio - ratio) < 0.005) {
          return s;
        }
        return {
          modelDownloads: { ...s.modelDownloads, [packId]: { ratio, status } },
        };
      });
    };

    const clearPackProgress = () => {
      set((s) => {
        if (!(packId in s.modelDownloads)) return s;
        const next = { ...s.modelDownloads };
        delete next[packId];
        return { modelDownloads: next, modelDownload: null };
      });
    };

    if (packId === 'kokoro-82m-q8' && playbackCtrl) {
      await db.modelPacks.update(packId, { status: 'downloading', errorMessage: undefined });
      setPackProgress(0.01, 'Starting Kokoro-82M download…');
      set({ modelPacks: await seedDefaultModelPacks() });
      try {
        await playbackCtrl.kokoroEngine.ensureLoaded((p) => {
          setPackProgress(p.ratio, p.status);
        });
        await db.modelPacks.update(packId, { status: 'installed', installedAt: Date.now() });
        clearPackProgress();
        set({ modelPacks: await seedDefaultModelPacks() });
        get().addToast('success', 'Kokoro-82M neural voice pack downloaded and cached for offline use.');
        await get().refreshStorageStatus();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Download failed.';
        await db.modelPacks.update(packId, { status: 'error', errorMessage: msg });
        clearPackProgress();
        set({ modelPacks: await seedDefaultModelPacks() });
        get().addToast('error', msg);
      }
      return;
    }

    if ((packId === 'whisper-tiny-en' || packId === 'whisper-base-en') && voiceCtrl) {
      const modelId = packId === 'whisper-base-en' ? 'onnx-community/whisper-base.en' : 'onnx-community/whisper-tiny.en';
      await db.modelPacks.update(packId, { status: 'downloading', errorMessage: undefined });
      setPackProgress(0.01, 'Starting Whisper download…');
      set({ modelPacks: await seedDefaultModelPacks() });
      try {
        await voiceCtrl.preloadWhisperModel(modelId);
        await db.modelPacks.update(packId, { status: 'installed', installedAt: Date.now() });
        await get().updateSetting('whisperModelId', modelId);
        clearPackProgress();
        set({ modelPacks: await seedDefaultModelPacks() });
        get().addToast('success', `Whisper model (${packId}) downloaded for offline voice commands.`);
        await get().refreshStorageStatus();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Download failed.';
        await db.modelPacks.update(packId, { status: 'error', errorMessage: msg });
        clearPackProgress();
        set({ modelPacks: await seedDefaultModelPacks() });
        get().addToast('error', msg);
      }
    }
  },

  deleteModelPack: async (packId) => {
    try {
      if (packId === 'kokoro-82m-q8') {
        playbackCtrl?.kokoroEngine.unload();
        if (get().settings.ttsEngine === 'kokoro') {
          await get().updateSetting('ttsEngine', 'system');
        }
      }
      if (packId === 'whisper-tiny-en' || packId === 'whisper-base-en') {
        voiceCtrl?.unloadModel();
      }
      // Remove matching entries from browser Cache Storage
      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        for (const name of names) {
          if (name.includes('transformers') || name.includes('model-cache')) {
            const cache = await caches.open(name);
            const keys = await cache.keys();
            for (const req of keys) {
              const url = req.url.toLowerCase();
              if (
                (packId === 'kokoro-82m-q8' && url.includes('kokoro')) ||
                (packId === 'whisper-tiny-en' && url.includes('whisper-tiny')) ||
                (packId === 'whisper-base-en' && url.includes('whisper-base'))
              ) {
                await cache.delete(req);
              }
            }
          }
        }
      }
      await db.modelPacks.update(packId, { status: 'not_downloaded', installedAt: undefined });
      set({ modelPacks: await seedDefaultModelPacks() });
      await get().refreshStorageStatus();
      get().addToast('info', 'Model pack removed from local cache.');
    } catch (err) {
      get().addToast('error', err instanceof Error ? err.message : 'Could not delete model cache.');
    }
  },

  previewVoice: async (voiceId, engine) => {
    const sample = 'Welcome to EyeGiveUp. This is how your study documents will sound when reading aloud.';
    const abort = new AbortController();
    try {
      if (engine === 'kokoro' && playbackCtrl) {
        playbackCtrl.kokoroEngine.setBackend(get().settings.kokoroBackend ?? 'wasm-q8');
        await playbackCtrl.kokoroEngine.ensureLoaded((p) => {
          set((s) => {
            const next = { ...s.modelDownloads };
            if (p.ratio >= 1) delete next['kokoro-82m-q8'];
            else next['kokoro-82m-q8'] = { ratio: p.ratio, status: p.status };
            return { modelDownloads: next };
          });
        });
        await playbackCtrl.kokoroEngine.speak(
          { text: sample, voiceId, rate: get().settings.speechRate, volume: get().settings.volume, signal: abort.signal },
          {},
        );
      } else if (playbackCtrl) {
        await playbackCtrl.systemEngine.speak(
          { text: sample, voiceId, rate: get().settings.speechRate, volume: get().settings.volume, signal: abort.signal },
          {},
        );
      }
    } catch (err) {
      get().addToast('error', err instanceof Error ? err.message : 'Voice preview failed.');
    }
  },

  executeVoiceCommand: async (cmd, _rawTranscript) => {
    const s = get();
    const ctrl = playbackCtrl;
    if (!ctrl) return;

    if (cmd.needsClarification && cmd.clarificationPrompt) {
      s.addToast('info', cmd.clarificationPrompt);
      await ctrl.speakSystemFeedback(cmd.clarificationPrompt);
      return;
    }

    switch (cmd.intent) {
      case 'start_reading':
      case 'resume':
        await ctrl.play();
        break;
      case 'start_beginning':
        await ctrl.jumpToPage(0, true, 0);
        break;
      case 'pause':
        ctrl.pause();
        break;
      case 'stop':
        ctrl.stop();
        break;
      case 'repeat_sentence':
        await ctrl.repeatSentence();
        break;
      case 'repeat_paragraph':
        await ctrl.repeatParagraph();
        break;
      case 'go_back_short':
        await ctrl.seekBySeconds(-s.settings.rewindShortSeconds);
        break;
      case 'go_back_seconds':
        await ctrl.seekBySeconds(-(cmd.slots.seconds ?? 10));
        break;
      case 'go_forward_seconds':
        await ctrl.seekBySeconds(cmd.slots.seconds ?? 10);
        break;
      case 'prev_sentence':
        await ctrl.stepSentence(-1);
        break;
      case 'next_sentence':
        await ctrl.stepSentence(1);
        break;
      case 'prev_paragraph':
        await ctrl.stepParagraphNav(-1);
        break;
      case 'next_paragraph':
      case 'skip_paragraph':
        await ctrl.stepParagraphNav(1);
        break;
      case 'prev_page':
        await ctrl.jumpToPage(s.playback.pageIndex - 1, s.playback.state === 'playing', 0);
        break;
      case 'next_page':
        await ctrl.jumpToPage(s.playback.pageIndex + 1, s.playback.state === 'playing', 0);
        break;
      case 'goto_page': {
        const target = (cmd.slots.page ?? 1) - 1;
        if (s.activeDocument && target >= 0 && target < s.activeDocument.pageCount) {
          await ctrl.jumpToPage(target, true, 0);
        } else {
          const msg = `Page ${cmd.slots.page} is out of range.`;
          s.addToast('warning', msg);
          await ctrl.speakSystemFeedback(msg);
        }
        break;
      }
      case 'speed_slower':
        await s.setSpeed(s.settings.speechRate - 0.25);
        break;
      case 'speed_faster':
        await s.setSpeed(s.settings.speechRate + 0.25);
        break;
      case 'speed_much_slower':
        await s.setSpeed(s.settings.speechRate - 0.5);
        break;
      case 'speed_much_faster':
        await s.setSpeed(s.settings.speechRate + 0.5);
        break;
      case 'speed_normal':
        await s.setSpeed(1.0);
        break;
      case 'speed_set':
        if (typeof cmd.slots.speed === 'number') await s.setSpeed(cmd.slots.speed);
        break;
      case 'where_are_we':
      case 'where_stopped': {
        const pos = ctrl.getLastPosition();
        const pageNum = (pos?.pageIndex ?? s.playback.pageIndex) + 1;
        const heading = ctrl.getCurrentHeadingText();
        const msg = heading
          ? `Page ${pageNum}, section ${heading}.`
          : `Page ${pageNum}, paragraph ${(pos?.paragraphIndex ?? 0) + 1}.`;
        s.addToast('info', msg);
        await ctrl.speakSystemFeedback(msg);
        break;
      }
      case 'last_word': {
        const word = s.playback.activeWordText || ctrl.getLastPosition()?.lastWord;
        const msg = word ? `The last word read was ${word}.` : 'No word has been spoken yet.';
        s.addToast('info', msg);
        await ctrl.speakSystemFeedback(msg);
        break;
      }
      case 'bookmark_this':
        await s.addBookmarkHere();
        await ctrl.speakSystemFeedback('Bookmark saved.');
        break;
      case 'save_position':
        await ctrl.persistCurrentNow();
        s.addToast('success', 'Current reading position saved.');
        await ctrl.speakSystemFeedback('Position saved.');
        break;
      case 'show_bookmarks':
        set({ activeView: 'bookmarks' });
        break;
      case 'skip_section':
        await ctrl.skipToNextSection();
        break;
      case 'read_heading': {
        const heading = ctrl.getCurrentHeadingText();
        await ctrl.speakSystemFeedback(heading ?? 'No heading detected on this page.');
        break;
      }
      case 'read_current_page':
        await ctrl.jumpToPage(s.playback.pageIndex, true, 0);
        break;
      case 'start_selection':
        await s.startFromSelection();
        break;
      default:
        break;
    }
  },

  addToast: (tone, text) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, tone, text }], liveAnnouncement: text }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 5200);
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));
