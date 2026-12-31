import {
  BookmarkPlus,
  Minimize2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Square,
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore';

export function DistractionFreeView() {
  const activeDocument = useAppStore((s) => s.activeDocument);
  const playback = useAppStore((s) => s.playback);
  const settings = useAppStore((s) => s.settings);
  const micStatus = useAppStore((s) => s.micStatus);
  const audioLevel = useAppStore((s) => s.audioLevel);

  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const stop = useAppStore((s) => s.stop);
  const seekSeconds = useAppStore((s) => s.seekSeconds);
  const stepParagraph = useAppStore((s) => s.stepParagraph);
  const setSpeed = useAppStore((s) => s.setSpeed);
  const toggleMic = useAppStore((s) => s.toggleMic);
  const addBookmarkHere = useAppStore((s) => s.addBookmarkHere);
  const setDistractionFree = useAppStore((s) => s.setDistractionFree);

  const isPlaying = playback.state === 'playing' || playback.state === 'buffering' || playback.state === 'loading';
  const pct = Math.round(playback.progressRatio * 100);
  const unit = playback.currentUnit;
  const micOn = micStatus !== 'off' && micStatus !== 'error';

  return (
    <div
      className="flex h-full flex-col justify-between p-6 md:p-10"
      style={{ background: 'var(--bg)', color: 'var(--text)' }}
    >
      {/* Top minimal bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono-tech text-[11px] tracking-widest uppercase" style={{ color: 'var(--accent)' }}>
            Distraction-Free Listening
          </p>
          <h1 className="truncate text-lg font-semibold md:text-xl">
            {activeDocument?.title ?? 'No document selected'}
          </h1>
          <p className="font-mono-tech text-xs" style={{ color: 'var(--text-muted)' }}>
            Page {playback.pageIndex + 1} of {activeDocument?.pageCount ?? 0} • {pct}% complete • {playback.state.toUpperCase()}
          </p>
        </div>
        <button
          type="button"
          className="brutal-btn min-h-11 px-3.5 text-xs"
          onClick={() => setDistractionFree(false)}
        >
          <Minimize2 size={15} />
          <span className="hidden sm:inline">Show PDF</span>
        </button>
      </div>

      {/* Central focal reading area */}
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center py-8 text-center">
        <p className="text-xl leading-relaxed font-medium md:text-3xl md:leading-relaxed">
          {unit ? (
            unit.sentence.words.map((w, idx) => (
              <span
                key={w.index}
                style={
                  settings.highlightWord && w.index === playback.activeWordIndex
                    ? {
                        background: 'var(--accent)',
                        color: '#FFFFFF',
                        borderRadius: 0,
                        padding: '0 6px',
                      }
                    : undefined
                }
              >
                {w.text}
                {idx < unit.sentence.words.length - 1 ? ' ' : ''}
              </span>
            ))
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>
              Press Play or say &ldquo;Start reading&rdquo; to begin listening.
            </span>
          )}
        </p>

        {/* Live mic indicator */}
        <div className="mt-8 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void toggleMic()}
            className={`brutal-btn min-h-11 px-4 text-xs ${micOn ? 'mic-active-pulse' : ''}`}
            style={micOn ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
          >
            {micOn ? <Mic size={16} /> : <MicOff size={16} />}
            <span>{micOn ? `Listening (${micStatus})` : 'Enable Voice Commands'}</span>
          </button>
          {micOn && (
            <div className="h-2 w-24 overflow-hidden" style={{ background: 'var(--border)', borderRadius: 1 }}>
              <div
                className="h-full transition-all duration-75"
                style={{ width: `${Math.round(audioLevel * 100)}%`, background: 'var(--accent)' }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Large touch-friendly controls */}
      <div className="mx-auto w-full max-w-2xl space-y-5">
        <div className="h-1.5 w-full overflow-hidden" style={{ background: 'var(--border)', borderRadius: 1 }}>
          <div className="h-full" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            className="brutal-btn h-14 w-14 p-0"
            aria-label="Previous paragraph"
            onClick={() => void stepParagraph(-1)}
          >
            <SkipBack size={22} />
          </button>
          <button
            type="button"
            className="brutal-btn h-14 w-14 p-0"
            aria-label={`Rewind ${settings.rewindShortSeconds} seconds`}
            onClick={() => void seekSeconds(-settings.rewindShortSeconds)}
          >
            <RotateCcw size={22} />
          </button>
          <button
            type="button"
            className="brutal-btn brutal-btn-accent h-20 w-20 p-0"
            style={{ boxShadow: '6px 6px 0px #FFFFFF' }}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={() => void togglePlayPause()}
          >
            {isPlaying ? <Pause size={32} /> : <Play size={32} />}
          </button>
          <button
            type="button"
            className="brutal-btn h-14 w-14 p-0"
            aria-label="Stop"
            onClick={stop}
          >
            <Square size={20} />
          </button>
          <button
            type="button"
            className="brutal-btn h-14 w-14 p-0"
            aria-label={`Forward ${settings.rewindShortSeconds} seconds`}
            onClick={() => void seekSeconds(settings.rewindShortSeconds)}
          >
            <RotateCw size={22} />
          </button>
          <button
            type="button"
            className="brutal-btn h-14 w-14 p-0"
            aria-label="Next paragraph"
            onClick={() => void stepParagraph(1)}
          >
            <SkipForward size={22} />
          </button>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button type="button" className="brutal-btn px-2.5 py-1 text-xs" onClick={() => void setSpeed(settings.speechRate - 0.25)}>
              -0.25x
            </button>
            <span className="font-mono-tech w-12 text-center text-sm font-semibold" style={{ color: 'var(--accent)' }}>
              {settings.speechRate.toFixed(2).replace(/\.00$/, '.0')}x
            </span>
            <button type="button" className="brutal-btn px-2.5 py-1 text-xs" onClick={() => void setSpeed(settings.speechRate + 0.25)}>
              +0.25x
            </button>
          </div>
          <button type="button" className="brutal-btn min-h-10 px-3 text-xs" onClick={() => void addBookmarkHere()}>
            <BookmarkPlus size={15} />
            <span>Bookmark</span>
          </button>
        </div>
      </div>
    </div>
  );
}
