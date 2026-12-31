import {
  Loader2,
  Maximize2,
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

export function TransportBar() {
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
  const setPushToTalkHeld = useAppStore((s) => s.setPushToTalkHeld);
  const setDistractionFree = useAppStore((s) => s.setDistractionFree);

  const isPlaying = playback.state === 'playing';
  const isBusy = playback.state === 'loading' || playback.state === 'buffering' || playback.state === 'seeking';
  const micActive = micStatus !== 'off' && micStatus !== 'error';
  const pct = Math.round(playback.progressRatio * 100);
  const disabled = !activeDocument;

  const cycleSpeed = () => {
    const steps = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5];
    const next = steps.find((s) => s > settings.speechRate + 0.01) ?? steps[0];
    void setSpeed(next);
  };

  return (
    <footer
      className="safe-bottom flex shrink-0 flex-col border-t"
      style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
    >
      {/* Sharp Energy Red progress timeline */}
      <div className="h-1.5 w-full" style={{ background: 'var(--border)' }}>
        <div
          className="h-full transition-all duration-200"
          style={{ width: `${pct}%`, background: 'var(--accent)' }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 md:px-4">
        {/* Left: Status & Position */}
        <div className="hidden min-w-0 flex-1 items-center gap-3 lg:flex">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">
              {activeDocument?.title ?? 'No PDF loaded'}
            </p>
            <p className="font-mono-tech truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {activeDocument
                ? `P${playback.pageIndex + 1}/${activeDocument.pageCount} • ${pct}% • ${playback.state.toUpperCase()}${
                    playback.activeWordText ? ` • "${playback.activeWordText}"` : ''
                  }`
                : 'Import a PDF to start listening'}
            </p>
          </div>
        </div>

        {/* Center: Primary Transport Controls */}
        <div className="flex flex-1 items-center justify-center gap-1.5 sm:gap-2 lg:flex-none">
          <button
            type="button"
            disabled={disabled}
            className="brutal-btn h-10 w-10 p-0"
            aria-label="Previous paragraph"
            title="Previous paragraph (Up arrow)"
            onClick={() => void stepParagraph(-1)}
          >
            <SkipBack size={16} />
          </button>

          <button
            type="button"
            disabled={disabled}
            className="brutal-btn h-10 w-10 p-0"
            aria-label={`Rewind ${settings.rewindShortSeconds} seconds`}
            title={`Rewind ${settings.rewindShortSeconds}s (Left arrow)`}
            onClick={() => void seekSeconds(-settings.rewindShortSeconds)}
          >
            <RotateCcw size={16} />
          </button>

          <button
            type="button"
            disabled={disabled}
            className="brutal-btn brutal-btn-accent h-11 min-w-11 px-5 text-xs"
            aria-label={isPlaying || isBusy ? 'Pause' : 'Play'}
            title="Play / Pause (Space)"
            onClick={() => void togglePlayPause()}
          >
            {isBusy ? (
              <Loader2 size={18} className="animate-spin" />
            ) : isPlaying ? (
              <Pause size={18} />
            ) : (
              <Play size={18} />
            )}
            <span className="hidden sm:inline">{isBusy ? 'Loading' : isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            className="brutal-btn h-10 w-10 p-0"
            aria-label="Stop"
            title="Stop & save position (S)"
            onClick={stop}
          >
            <Square size={14} />
          </button>

          <button
            type="button"
            disabled={disabled}
            className="brutal-btn h-10 w-10 p-0"
            aria-label={`Forward ${settings.rewindShortSeconds} seconds`}
            title={`Forward ${settings.rewindShortSeconds}s (Right arrow)`}
            onClick={() => void seekSeconds(settings.rewindShortSeconds)}
          >
            <RotateCw size={16} />
          </button>

          <button
            type="button"
            disabled={disabled}
            className="brutal-btn h-10 w-10 p-0"
            aria-label="Next paragraph"
            title="Next paragraph (Down arrow)"
            onClick={() => void stepParagraph(1)}
          >
            <SkipForward size={16} />
          </button>
        </div>

        {/* Right: Speed, Mic & Distraction-Free */}
        <div className="flex flex-1 items-center justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={cycleSpeed}
            className="brutal-btn font-mono-tech h-10 px-2.5 text-xs font-semibold"
            aria-label={`Speech speed ${settings.speechRate}x. Click to cycle.`}
            title="Cycle speech speed ([ / ])"
            style={{ color: '#FFFFFF', background: 'var(--bg)', borderColor: 'var(--accent)' }}
          >
            {settings.speechRate.toFixed(2).replace(/\.00$/, '.0')}x
          </button>

          {settings.listeningMode === 'push-to-talk' && micActive ? (
            <button
              type="button"
              onMouseDown={() => setPushToTalkHeld(true)}
              onMouseUp={() => setPushToTalkHeld(false)}
              onMouseLeave={() => setPushToTalkHeld(false)}
              onTouchStart={() => setPushToTalkHeld(true)}
              onTouchEnd={() => setPushToTalkHeld(false)}
              className="brutal-btn brutal-btn-accent h-10 px-3 text-xs"
              aria-label="Hold to speak command"
            >
              <Mic size={15} />
              <span className="hidden sm:inline">Hold</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void toggleMic()}
            className={`brutal-btn h-10 px-3 text-xs ${micActive ? 'mic-active-pulse' : ''}`}
            aria-label={micActive ? 'Turn off voice command microphone' : 'Turn on voice command microphone'}
            title={`Voice Commands (${micStatus}) — shortcut M`}
            style={
              micActive
                ? { borderColor: 'var(--accent)', color: 'var(--accent)', background: 'var(--accent-muted)' }
                : micStatus === 'error'
                  ? { borderColor: 'var(--danger)', color: 'var(--danger)' }
                  : undefined
            }
          >
            {micActive ? <Mic size={15} /> : <MicOff size={15} />}
            <span className="hidden md:inline">
              {micStatus === 'downloading'
                ? 'Model…'
                : micActive
                  ? micStatus === 'processing'
                    ? 'Parsing'
                    : micStatus === 'speech_detected'
                      ? 'Hearing'
                      : 'Mic On'
                  : 'Voice'}
            </span>
            {micActive && (
              <span
                className="ml-0.5 inline-block h-3 w-1 overflow-hidden"
                style={{ background: 'var(--border)' }}
                aria-hidden="true"
              >
                <span
                  className="block w-full transition-all duration-75"
                  style={{ height: `${Math.max(15, Math.round(audioLevel * 100))}%`, background: 'var(--accent)' }}
                />
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={disabled}
            className="brutal-btn hidden h-10 w-10 p-0 sm:inline-flex"
            aria-label="Open distraction-free listening mode"
            title="Distraction-free audio mode (F)"
            onClick={() => setDistractionFree(true)}
          >
            <Maximize2 size={15} />
          </button>
        </div>
      </div>

      {/* Inline error bar if playback failed */}
      {playback.errorMessage && (
        <div
          className="border-t px-4 py-1.5 text-xs"
          style={{ borderColor: 'var(--danger)', background: 'var(--danger-muted)', color: 'var(--danger)' }}
        >
          {playback.errorMessage}
        </div>
      )}
    </footer>
  );
}
