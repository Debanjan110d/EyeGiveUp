import { useEffect, useRef } from 'react';
import {
  Bookmark,
  BookOpen,
  Clock,
  FileText,
  Library,
  Menu,
  Settings,
  Upload,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { useAppStore, type ActiveView } from './stores/appStore';
import { ErrorBoundary, ToastContainer } from './components/Common/Common';
import { LibraryView } from './components/Library/LibraryView';
import { PdfViewer } from './components/Viewer/PdfViewer';
import { DistractionFreeView } from './components/DistractionFree/DistractionFreeView';
import { BookmarksView, HistoryView } from './components/Study/StudyPanels';
import { SettingsView } from './components/Settings/SettingsView';
import { TransportBar } from './components/Layout/TransportBar';
import { AuthModal } from './components/Auth/AuthModal';
import { EmailVerifiedPage } from './components/Auth/EmailVerifiedPage';
import { AdminPanel } from './components/Admin/AdminPanel';

import { EyeGiveUpLogo, EyeGiveUpMark } from './components/Common/BrandLogo';

export function App() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  // Separate standalone Admin Panel route — intentionally NOT linked anywhere in main UI.
  if (/^\/admin\/?$/i.test(pathname)) {
    return (
      <ErrorBoundary>
        <AdminPanel />
      </ErrorBoundary>
    );
  }

  // Dedicated email-verification landing page redirected from Supabase confirmation emails.
  if (/^\/auth\/verified\/?$/i.test(pathname)) {
    return (
      <ErrorBoundary>
        <EmailVerifiedPage />
      </ErrorBoundary>
    );
  }

  return <MainReaderApp />;
}

function MainReaderApp() {
  const init = useAppStore((s) => s.init);
  const initialized = useAppStore((s) => s.initialized);
  const online = useAppStore((s) => s.online);
  const activeView = useAppStore((s) => s.activeView);
  const distractionFree = useAppStore((s) => s.distractionFree);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const documents = useAppStore((s) => s.documents);
  const activeDocument = useAppStore((s) => s.activeDocument);
  const bookmarks = useAppStore((s) => s.bookmarks);
  const liveAnnouncement = useAppStore((s) => s.liveAnnouncement);
  const settings = useAppStore((s) => s.settings);
  const modelDownloads = useAppStore((s) => s.modelDownloads);
  const authUser = useAppStore((s) => s.authUser);
  const guestUsesUsed = useAppStore((s) => s.guestUsesUsed);
  const guestUsesMax = useAppStore((s) => s.guestUsesMax);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);

  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const openDocument = useAppStore((s) => s.openDocument);
  const importFiles = useAppStore((s) => s.importFiles);
  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const stop = useAppStore((s) => s.stop);
  const seekSeconds = useAppStore((s) => s.seekSeconds);
  const stepSentence = useAppStore((s) => s.stepSentence);
  const stepParagraph = useAppStore((s) => s.stepParagraph);
  const navigateToPage = useAppStore((s) => s.navigateToPage);
  const setSpeed = useAppStore((s) => s.setSpeed);
  const addBookmarkHere = useAppStore((s) => s.addBookmarkHere);
  const setDistractionFree = useAppStore((s) => s.setDistractionFree);
  const toggleMic = useAppStore((s) => s.toggleMic);
  const setPushToTalkHeld = useAppStore((s) => s.setPushToTalkHeld);

  const quickImportRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void init();
  }, [init]);

  // Global keyboard shortcuts for desktop Windows reading workflow
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      // Push-to-talk shortcut works anytime (Ctrl+Shift+Space)
      if (e.ctrlKey && e.shiftKey && e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) setPushToTalkHeld(true);
        return;
      }

      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

      const store = useAppStore.getState();
      switch (e.code) {
        case 'Space':
          if (store.activeDocument) {
            e.preventDefault();
            void togglePlayPause();
          }
          break;
        case 'KeyS':
          if (store.activeDocument) {
            e.preventDefault();
            stop();
          }
          break;
        case 'ArrowLeft':
          if (!store.activeDocument) return;
          e.preventDefault();
          if (e.shiftKey) void stepSentence(-1);
          else void seekSeconds(-store.settings.rewindShortSeconds);
          break;
        case 'ArrowRight':
          if (!store.activeDocument) return;
          e.preventDefault();
          if (e.shiftKey) void stepSentence(1);
          else void seekSeconds(store.settings.rewindShortSeconds);
          break;
        case 'ArrowUp':
          if (!store.activeDocument) return;
          e.preventDefault();
          void stepParagraph(-1);
          break;
        case 'ArrowDown':
          if (!store.activeDocument) return;
          e.preventDefault();
          void stepParagraph(1);
          break;
        case 'PageUp':
          if (!store.activeDocument) return;
          e.preventDefault();
          void navigateToPage(store.playback.pageIndex - 1, false);
          break;
        case 'PageDown':
          if (!store.activeDocument) return;
          e.preventDefault();
          void navigateToPage(store.playback.pageIndex + 1, false);
          break;
        case 'BracketLeft':
          e.preventDefault();
          void setSpeed(store.settings.speechRate - 0.25);
          break;
        case 'BracketRight':
          e.preventDefault();
          void setSpeed(store.settings.speechRate + 0.25);
          break;
        case 'KeyB':
          if (store.activeDocument) {
            e.preventDefault();
            void addBookmarkHere();
          }
          break;
        case 'KeyF':
          if (store.activeDocument) {
            e.preventDefault();
            setDistractionFree(!store.distractionFree);
          }
          break;
        case 'KeyM':
          e.preventDefault();
          void toggleMic();
          break;
        default:
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'Control' || e.key === 'Shift') {
        setPushToTalkHeld(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    togglePlayPause,
    stop,
    seekSeconds,
    stepSentence,
    stepParagraph,
    navigateToPage,
    setSpeed,
    addBookmarkHere,
    setDistractionFree,
    toggleMic,
    setPushToTalkHeld,
  ]);

  if (!initialized) {
    return (
      <div className="flex h-full items-center justify-center" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
        <div className="flex items-center gap-3 text-sm font-medium">
          <EyeGiveUpMark size={32} />
          <span className="font-mono-tech tracking-widest uppercase">Initializing EyeGiveUp…</span>
        </div>
      </div>
    );
  }

  if (distractionFree) {
    return (
      <ErrorBoundary>
        <DistractionFreeView />
        <ToastContainer />
        <div className="sr-only" aria-live="polite">{liveAnnouncement}</div>
      </ErrorBoundary>
    );
  }

  const navItems: Array<{ id: ActiveView; label: string; icon: typeof Library }> = [
    { id: 'reader', label: 'Reader', icon: BookOpen },
    { id: 'library', label: 'Library', icon: Library },
    { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
    { id: 'history', label: 'History', icon: Clock },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <ErrorBoundary>
      <div className="flex h-full w-full flex-col overflow-hidden" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
        {/* Top bar — Steel Blue structural header with Energy Red bottom accent rule */}
        <header
          className="safe-top flex h-14 shrink-0 items-center justify-between gap-3 border-b-2 px-3 md:px-4"
          style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="brutal-btn h-9 w-9 p-0"
              aria-label={sidebarOpen ? 'Close navigation sidebar' : 'Open navigation sidebar'}
              onClick={() => setSidebarOpen(!sidebarOpen)}
            >
              {sidebarOpen ? (
                <>
                  <X size={16} className="md:hidden" />
                  <Menu size={16} className="hidden md:block" />
                </>
              ) : (
                <Menu size={16} />
              )}
            </button>
            <EyeGiveUpLogo size={30} />
            <span className="hidden text-xs lg:inline" style={{ color: 'var(--border)' }}>/</span>
            <span className="font-mono-tech hidden truncate text-xs lg:inline" style={{ color: 'var(--text-muted)' }}>
              {activeDocument ? activeDocument.title : 'OFFLINE VOICE PDF READER'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!online && (
              <span
                className="font-mono-tech inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] tracking-wider uppercase"
                style={{ borderColor: 'var(--warning)', color: 'var(--warning)', borderRadius: 2 }}
              >
                <WifiOff size={11} /> Offline
              </span>
            )}
            <span
              className="font-mono-tech hidden border px-2 py-0.5 text-[10px] tracking-wider uppercase sm:inline-block"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)', borderRadius: 2 }}
              title="Active speech engine"
            >
              {settings.ttsEngine === 'kokoro'
                ? 'KOKORO WASM'
                : settings.ttsEngine === 'natural'
                  ? 'NATURAL VOICE'
                  : 'LOCAL VOICE'}
            </span>

            <input
              ref={quickImportRef}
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
            {!authUser && (
              <span
                className="font-mono-tech hidden border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase sm:inline-block"
                style={{
                  borderColor: guestUsesUsed >= guestUsesMax ? 'var(--accent)' : 'var(--border-strong)',
                  color: guestUsesUsed >= guestUsesMax ? 'var(--accent)' : 'var(--text-muted)',
                }}
                title="Free guest tries before sign-in is required"
              >
                TRIAL {Math.max(0, guestUsesMax - guestUsesUsed)}/{guestUsesMax}
              </span>
            )}

            <button
              type="button"
              className="brutal-btn h-8 px-2.5 text-xs"
              aria-label={authUser ? 'Open account profile' : 'Sign in or create free account'}
              onClick={() => setAuthModalOpen(true)}
            >
              <User size={13} />
              <span className="hidden md:inline">
                {authUser ? authUser.email?.split('@')[0] || 'Account' : 'Sign In'}
              </span>
            </button>

            <button
              type="button"
              className="brutal-btn brutal-btn-accent h-8 px-3 text-xs"
              onClick={() => quickImportRef.current?.click()}
            >
              <Upload size={13} />
              <span className="hidden sm:inline">Import PDF</span>
            </button>
          </div>
        </header>

        {/* Global model download progress ribbon (independent per-pack rows — zero flicker) */}
        {Object.keys(modelDownloads).length > 0 && (
          <div
            className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b px-4 py-1.5 text-xs"
            style={{ background: 'var(--accent-muted)', borderColor: 'var(--accent-border)' }}
          >
            {Object.entries(modelDownloads)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([packId, prog]) => (
                <div key={packId} className="flex items-center gap-2.5">
                  <span className="font-mono-tech text-[11px] font-medium whitespace-nowrap">
                    {prog.status}
                  </span>
                  <div className="h-1.5 w-28 shrink-0 overflow-hidden" style={{ background: 'var(--border)' }}>
                    <div
                      className="h-full transition-[width] duration-150 ease-out"
                      style={{ width: `${Math.max(2, Math.round(prog.ratio * 100))}%`, background: 'var(--accent)' }}
                    />
                  </div>
                  <span className="font-mono-tech w-9 text-right shrink-0">
                    {Math.round(prog.ratio * 100)}%
                  </span>
                </div>
              ))}
          </div>
        )}

        {/* Main Workspace: Sidebar + Content */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {sidebarOpen && (
            <>
              {/* Mobile/tablet overlay backdrop */}
              <div
                className="fixed inset-0 z-20 bg-black/50 md:hidden"
                onClick={() => setSidebarOpen(false)}
                aria-hidden="true"
              />
              <aside
                className="fixed inset-y-0 left-0 z-30 flex w-64 shrink-0 flex-col border-r md:static md:z-auto"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
              >
                <nav aria-label="Primary navigation" className="space-y-0.5 p-2.5">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveView(item.id);
                          if (window.innerWidth < 768) setSidebarOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm font-medium transition-colors"
                        style={{
                          background: active ? 'var(--accent)' : 'transparent',
                          color: active ? '#FFFFFF' : 'var(--text-secondary)',
                          borderLeft: active ? '4px solid #FFFFFF' : '4px solid transparent',
                          borderRadius: 0,
                          fontWeight: active ? 700 : 500,
                        }}
                      >
                        <Icon size={16} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                {/* Recent Documents */}
                <div className="flex min-h-0 flex-1 flex-col border-t p-2.5" style={{ borderColor: 'var(--border)' }}>
                  <p className="font-mono-tech mb-2 px-2 text-[10px] tracking-widest uppercase" style={{ color: 'var(--text-muted)' }}>
                    Recent PDFs ({documents.length})
                  </p>
                  <div className="flex-1 space-y-1 overflow-y-auto">
                    {documents.length === 0 ? (
                      <p className="px-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                        No files yet.
                      </p>
                    ) : (
                      documents.slice(0, 12).map((d) => {
                        const isCurr = activeDocument?.id === d.id;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              void openDocument(d.id);
                              if (window.innerWidth < 768) setSidebarOpen(false);
                            }}
                            className="flex w-full items-start gap-2 px-2 py-1.5 text-left transition-colors"
                            style={{
                              background: isCurr ? 'var(--surface-elevated)' : 'transparent',
                              borderRadius: 4,
                            }}
                          >
                            <FileText size={14} className="mt-0.5 shrink-0" style={{ color: isCurr ? 'var(--accent)' : 'var(--text-muted)' }} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium">{d.title}</p>
                              <p className="font-mono-tech text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                P{d.lastPageIndex + 1}/{d.pageCount} • {Math.round((d.progressRatio ?? 0) * 100)}%
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Quick bookmarks count footer */}
                <div className="border-t p-3 text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tech text-[10px] tracking-wider uppercase">Saved Bookmarks</span>
                    <span className="font-mono-tech font-semibold" style={{ color: 'var(--text)' }}>{bookmarks.length}</span>
                  </div>
                </div>
              </aside>
            </>
          )}

          {/* Active view pane */}
          <main className="min-w-0 flex-1 overflow-hidden">
            {activeView === 'reader' && <PdfViewer />}
            {activeView === 'library' && <LibraryView />}
            {activeView === 'bookmarks' && <BookmarksView />}
            {activeView === 'history' && <HistoryView />}
            {activeView === 'settings' && <SettingsView />}
          </main>
        </div>

        {/* Bottom persistent transport bar */}
        <TransportBar />

        <AuthModal />
        <ToastContainer />
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </div>
      </div>
    </ErrorBoundary>
  );
}
export default App;
