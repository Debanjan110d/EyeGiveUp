import { useEffect, useRef, useState } from 'react';
import {
  Database,
  Download,
  HardDrive,
  Keyboard,
  Mic,
  Moon,
  Play,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { syncAdapter, useAppStore } from '../../stores/appStore';
import { exportBackup, importBackup, triggerBackupDownload } from '../../modules/offline-storage/backup';
import { clearLogs, getRecentLogs } from '../../modules/offline-storage/logger';
import { formatFileSize, KEYBOARD_SHORTCUTS, SPEED_PRESETS } from '../../modules/accessibility/helpers';
import { parseVoiceCommand, describeCommand } from '../../modules/command-interpreter/commandInterpreter';
import type { DiagnosticLogRecord, HighlightColor, ListeningMode } from '../../modules/types';

type TabId = 'voices' | 'reading' | 'voice-cmd' | 'display' | 'offline';

export function SettingsView() {
  const settings = useAppStore((s) => s.settings);
  const online = useAppStore((s) => s.online);
  const storageStatus = useAppStore((s) => s.storageStatus);
  const modelPacks = useAppStore((s) => s.modelPacks);
  const modelDownloads = useAppStore((s) => s.modelDownloads);
  const systemVoices = useAppStore((s) => s.systemVoices);
  const naturalVoices = useAppStore((s) => s.naturalVoices);
  const kokoroVoices = useAppStore((s) => s.kokoroVoices);
  const commandLog = useAppStore((s) => s.commandLog);

  const updateSetting = useAppStore((s) => s.updateSetting);
  const downloadModelPack = useAppStore((s) => s.downloadModelPack);
  const deleteModelPack = useAppStore((s) => s.deleteModelPack);
  const previewVoice = useAppStore((s) => s.previewVoice);
  const refreshStorageStatus = useAppStore((s) => s.refreshStorageStatus);
  const refreshLibrary = useAppStore((s) => s.refreshLibrary);
  const executeVoiceCommand = useAppStore((s) => s.executeVoiceCommand);
  const addToast = useAppStore((s) => s.addToast);

  const [tab, setTab] = useState<TabId>('voices');
  const [includeTextInBackup, setIncludeTextInBackup] = useState(false);
  const [logs, setLogs] = useState<DiagnosticLogRecord[]>([]);
  const [testPhrase, setTestPhrase] = useState('');
  const backupInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (tab === 'offline') {
      void refreshStorageStatus();
      void getRecentLogs(40).then(setLogs);
    }
  }, [tab, refreshStorageStatus]);

  const syncStatus = syncAdapter.getStatus();

  const handleExport = async () => {
    try {
      const payload = await exportBackup({
        includeExtractedText: includeTextInBackup,
        includeSettings: true,
        includeHistory: true,
      });
      triggerBackupDownload(payload);
      addToast('success', 'Portable backup exported.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await importBackup(parsed);
      await refreshLibrary();
      addToast(
        'success',
        `Restored ${res.documentsRestored} doc records, ${res.positionsRestored} positions, ${res.bookmarksRestored} bookmarks.`,
      );
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Backup import failed.');
    }
  };

  const handleTestCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhrase.trim()) return;
    const cmd = parseVoiceCommand(testPhrase);
    addToast('info', `Parsed: ${describeCommand(cmd)} (conf ${Math.round(cmd.confidence * 100)}%)`);
    await executeVoiceCommand(cmd, testPhrase);
    setTestPhrase('');
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof Volume2 }> = [
    { id: 'voices', label: 'Voices & Models', icon: Volume2 },
    { id: 'reading', label: 'Speech & PDF', icon: Play },
    { id: 'voice-cmd', label: 'Voice Commands', icon: Mic },
    { id: 'display', label: 'Display & Keys', icon: Keyboard },
    { id: 'offline', label: 'Offline & Backup', icon: HardDrive },
  ];

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="border-b pb-4" style={{ borderColor: 'var(--border)' }}>
          <p className="font-mono-tech mb-1 text-[11px] tracking-widest uppercase" style={{ color: 'var(--accent)' }}>
            Configuration
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Settings &amp; Offline Readiness</h1>
        </div>

        {/* Tab strip */}
        <div className="flex flex-wrap gap-1.5 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="brutal-btn min-h-10 px-3 text-xs"
                style={
                  active
                    ? { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'var(--accent)' }
                    : undefined
                }
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: VOICES & MODELS */}
        {tab === 'voices' && (
          <div className="space-y-6">
            <section className="space-y-3 border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <h2 className="font-heading text-base font-bold uppercase">Active Free Speech Engine</h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <button
                  type="button"
                  onClick={() => void updateSetting('ttsEngine', 'kokoro')}
                  className="border-2 p-3.5 text-left transition-colors"
                  style={{
                    borderColor: settings.ttsEngine === 'kokoro' ? 'var(--accent)' : 'var(--border)',
                    background: settings.ttsEngine === 'kokoro' ? 'var(--accent-muted)' : 'var(--bg)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">Kokoro-82M Neural</span>
                    <span className="font-mono-tech text-[10px] font-bold uppercase" style={{ color: 'var(--accent)' }}>Offline</span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Fixed WASM q8 backend (no WebGPU humming bug). 12 top-graded Apache 2.0 neural voices cached offline (~86 MB).
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => void updateSetting('ttsEngine', 'natural')}
                  className="border-2 p-3.5 text-left transition-colors"
                  style={{
                    borderColor: settings.ttsEngine === 'natural' ? 'var(--accent)' : 'var(--border)',
                    background: settings.ttsEngine === 'natural' ? 'var(--accent-muted)' : 'var(--bg)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">Edge / Natural Voices</span>
                    <span className="font-mono-tech text-[10px] font-bold uppercase" style={{ color: 'var(--accent)' }}>0 MB</span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Free studio-grade Natural voices built into Edge &amp; Chrome (incl. Indian English, Hindi &amp; Bengali) with exact word sync.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => void updateSetting('ttsEngine', 'system')}
                  className="border-2 p-3.5 text-left transition-colors"
                  style={{
                    borderColor: settings.ttsEngine === 'system' ? 'var(--accent)' : 'var(--border)',
                    background: settings.ttsEngine === 'system' ? 'var(--accent-muted)' : 'var(--bg)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">Local OS Voices</span>
                    <span className="font-mono-tech text-[10px] font-bold uppercase" style={{ color: 'var(--accent)' }}>Offline</span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Instant built-in Windows/Android offline voices with zero download and native word-boundary highlighting.
                  </p>
                </button>
              </div>

              {settings.ttsEngine === 'system' ? (
                <div className="space-y-2 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="sys-voice-select" className="text-xs font-medium">
                      Local System Voice ({systemVoices.length} available)
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <input
                        type="checkbox"
                        checked={settings.allowOnlineVoices}
                        onChange={(e) => void updateSetting('allowOnlineVoices', e.target.checked)}
                      />
                      Show browser network voices too
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <select
                      id="sys-voice-select"
                      value={settings.ttsVoiceId}
                      onChange={(e) => void updateSetting('ttsVoiceId', e.target.value)}
                      className="h-10 flex-1 border-2 px-3 text-xs"
                      style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      <option value="">Default Local English Voice</option>
                      {systemVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.language}) {v.localOnly ? '[Offline]' : '[Online Free]'}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="brutal-btn h-10 px-3 text-xs"
                      onClick={() => void previewVoice(settings.ttsVoiceId, 'system')}
                    >
                      <Play size={13} /> Preview
                    </button>
                  </div>
                </div>
              ) : settings.ttsEngine === 'natural' ? (
                <div className="space-y-2 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="natural-voice-select" className="text-xs font-medium">
                      Browser Natural / Neural Voices ({naturalVoices.length} detected)
                    </label>
                    <span className="font-mono-tech text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                      Tip: Open in Microsoft Edge for 50+ free Natural voices
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <select
                      id="natural-voice-select"
                      value={settings.naturalVoiceId}
                      onChange={(e) => void updateSetting('naturalVoiceId', e.target.value)}
                      className="h-10 flex-1 border-2 px-3 text-xs"
                      style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      <option value="">Best Available Natural Voice</option>
                      {naturalVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.language}) {v.localOnly ? '[Offline]' : '[Online Free]'}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="brutal-btn brutal-btn-accent h-10 px-3 text-xs"
                      onClick={() => void previewVoice(settings.naturalVoiceId, 'natural')}
                    >
                      <Play size={13} /> Preview
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block space-y-1 text-xs">
                      <span className="font-medium">Kokoro Runtime Backend</span>
                      <select
                        value={settings.kokoroBackend ?? 'wasm-q8'}
                        onChange={(e) =>
                          void updateSetting('kokoroBackend', e.target.value as 'wasm-q8' | 'webgpu-fp32')
                        }
                        className="h-10 w-full border-2 px-3 text-xs"
                        style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
                      >
                        <option value="wasm-q8">WASM q8 (Recommended — Clean Audio, Fixes Humming)</option>
                        <option value="webgpu-fp32">WebGPU fp32 (Experimental — May Hum on Some GPUs)</option>
                      </select>
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="font-medium">Kokoro-82M Voice (Ranked by Quality Grade)</span>
                      <div className="flex gap-2">
                        <select
                          id="kokoro-voice-select"
                          value={settings.kokoroVoiceId}
                          onChange={(e) => void updateSetting('kokoroVoiceId', e.target.value)}
                          className="h-10 flex-1 border-2 px-3 text-xs"
                          style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
                        >
                          {kokoroVoices.map((v) => (
                            <option key={v.id} value={v.id}>
                              [{v.grade ?? 'B'}] {v.name} — {v.description}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="brutal-btn brutal-btn-accent h-10 px-3 text-xs"
                          onClick={() => void previewVoice(settings.kokoroVoiceId, 'kokoro')}
                        >
                          <Play size={13} /> Preview
                        </button>
                      </div>
                    </label>
                  </div>
                </div>
              )}
            </section>

            {/* Downloadable Offline Model Packs */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Downloadable Offline Model Packs</h2>
              <div className="space-y-2.5">
                {modelPacks.map((pack) => {
                  const packProgress = modelDownloads[pack.id];
                  const isDownloading = Boolean(packProgress) || pack.status === 'downloading';
                  const pct = packProgress ? Math.max(2, Math.round(packProgress.ratio * 100)) : 2;
                  return (
                    <div
                      key={pack.id}
                      className="border p-4"
                      style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold">{pack.name}</h3>
                            <span
                              className="font-mono-tech border px-1.5 py-0.5 text-[10px] uppercase"
                              style={{
                                borderColor: pack.status === 'installed' ? 'var(--accent)' : 'var(--border-strong)',
                                color: pack.status === 'installed' ? 'var(--accent)' : 'var(--text-muted)',
                                borderRadius: 2,
                              }}
                            >
                              {pack.status.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {pack.description}
                          </p>
                          <p className="font-mono-tech mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Lang: {pack.language.toUpperCase()} • Size: {formatFileSize(pack.sizeBytes)} • License: {pack.license}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {pack.status === 'roadmap' ? (
                            <span className="font-mono-tech text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Not ready yet
                            </span>
                          ) : pack.status === 'installed' ? (
                            <button
                              type="button"
                              className="brutal-btn brutal-btn-danger h-9 px-3 text-xs"
                              onClick={() => void deleteModelPack(pack.id)}
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          ) : pack.engine === 'tesseract' ? (
                            <span className="font-mono-tech text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Auto on OCR
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isDownloading}
                              className="brutal-btn brutal-btn-accent h-9 px-3 text-xs"
                              onClick={() => void downloadModelPack(pack.id)}
                            >
                              <Download size={13} /> {isDownloading ? 'Downloading…' : 'Download'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isDownloading && (
                        <div className="mt-3 space-y-1">
                          <div className="flex justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            <span>{packProgress?.status ?? 'Preparing download…'}</span>
                            <span className="font-mono-tech w-10 text-right">{packProgress ? Math.round(packProgress.ratio * 100) : 0}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden" style={{ background: 'var(--border)' }}>
                            <div
                              className="h-full transition-[width] duration-150 ease-out"
                              style={{ width: `${pct}%`, background: 'var(--accent)' }}
                            />
                          </div>
                        </div>
                      )}
                      {pack.errorMessage && (
                        <p className="mt-2 text-xs" style={{ color: 'var(--danger)' }}>
                          {pack.errorMessage}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: SPEECH & PDF */}
        {tab === 'reading' && (
          <div className="space-y-4 border p-5" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="speed-slider" className="text-sm font-medium">Speech Speed</label>
                <span className="font-mono-tech text-sm font-semibold" style={{ color: 'var(--accent)' }}>
                  {settings.speechRate.toFixed(2).replace(/\.00$/, '.0')}x
                </span>
              </div>
              <input
                id="speed-slider"
                type="range"
                min={0.5}
                max={3.0}
                step={0.05}
                value={settings.speechRate}
                onChange={(e) => void updateSetting('speechRate', Number(e.target.value))}
                className="tech-slider w-full"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SPEED_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => void updateSetting('speechRate', p)}
                    className="brutal-btn font-mono-tech px-2.5 py-1 text-xs"
                    style={
                      Math.abs(settings.speechRate - p) < 0.01
                        ? { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'var(--accent)' }
                        : undefined
                    }
                  >
                    {p}x
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs">
                <span className="font-medium">Volume ({Math.round(settings.volume * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.volume}
                  onChange={(e) => void updateSetting('volume', Number(e.target.value))}
                  className="tech-slider w-full"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="font-medium">Paragraph Pause ({settings.paragraphPauseMs} ms)</span>
                <input
                  type="range"
                  min={0}
                  max={1200}
                  step={50}
                  value={settings.paragraphPauseMs}
                  onChange={(e) => void updateSetting('paragraphPauseMs', Number(e.target.value))}
                  className="tech-slider w-full"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="font-medium">&ldquo;Go back a little&rdquo; interval (seconds)</span>
                <input
                  type="number"
                  min={3}
                  max={120}
                  value={settings.rewindShortSeconds}
                  onChange={(e) => void updateSetting('rewindShortSeconds', Math.max(3, Math.min(120, Number(e.target.value) || 10)))}
                  className="h-9 w-full border px-3 text-xs"
                  style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 4 }}
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="font-medium">Table Reading Mode</span>
                <select
                  value={settings.tableReadMode}
                  onChange={(e) => void updateSetting('tableReadMode', e.target.value as 'normal' | 'structured')}
                  className="h-9 w-full border px-3 text-xs"
                  style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 4 }}
                >
                  <option value="structured">Structured (row &amp; column headers)</option>
                  <option value="normal">Normal flow</option>
                </select>
              </label>
            </div>

            <div className="space-y-2.5 border-t pt-4 text-sm" style={{ borderColor: 'var(--border)' }}>
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={settings.skipHeadersFooters}
                  onChange={(e) => void updateSetting('skipHeadersFooters', e.target.checked)}
                />
                <span>Skip repeating page headers &amp; footers automatically</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={settings.mathToSpeech}
                  onChange={(e) => void updateSetting('mathToSpeech', e.target.checked)}
                />
                <span>Convert mathematical expressions into natural spoken English</span>
              </label>
            </div>
          </div>
        )}

        {/* TAB 3: VOICE COMMANDS */}
        {tab === 'voice-cmd' && (
          <div className="space-y-5">
            <div className="space-y-4 border p-5" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium">Recognition Engine</span>
                  <select
                    value={settings.asrEngine}
                    onChange={(e) => void updateSetting('asrEngine', e.target.value as 'whisper' | 'browser')}
                    className="h-9 w-full border px-3 text-xs"
                    style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 4 }}
                  >
                    <option value="whisper">Offline Whisper Worker (Local, Recommended)</option>
                    <option value="browser">Browser SpeechRecognition (Opt-in, may use network)</option>
                  </select>
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium">Listening Mode</span>
                  <select
                    value={settings.listeningMode}
                    onChange={(e) => void updateSetting('listeningMode', e.target.value as ListeningMode)}
                    className="h-9 w-full border px-3 text-xs"
                    style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 4 }}
                  >
                    <option value="manual">Manual microphone toggle</option>
                    <option value="continuous">Continuous listening while reading</option>
                    <option value="push-to-talk">Push-to-talk (hold {settings.pushToTalkShortcut})</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium">VAD Sensitivity ({Math.round(settings.vadSensitivity * 100)}%)</span>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={settings.vadSensitivity}
                  onChange={(e) => void updateSetting('vadSensitivity', Number(e.target.value))}
                  className="tech-slider w-full"
                />
              </label>

              <div className="space-y-2 text-sm">
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={settings.bargeInEnabled}
                    onChange={(e) => void updateSetting('bargeInEnabled', e.target.checked)}
                  />
                  <span>Enable barge-in interruption while reading aloud</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={settings.echoGuardEnabled}
                    onChange={(e) => void updateSetting('echoGuardEnabled', e.target.checked)}
                  />
                  <span>Enable Echo Guard (ignore transcripts matching recent TTS output)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={settings.spokenFeedbackEnabled}
                    onChange={(e) => void updateSetting('spokenFeedbackEnabled', e.target.checked)}
                  />
                  <span>Speak brief confirmations (&ldquo;Position saved&rdquo;, last word, clarification prompts)</span>
                </label>
              </div>

              {/* Interactive Command Parser Tester */}
              <form onSubmit={handleTestCommand} className="border-t pt-4" style={{ borderColor: 'var(--border)' }}>
                <label htmlFor="cmd-test" className="mb-1.5 block text-xs font-medium">
                  Test Natural Command Parser (no mic required)
                </label>
                <div className="flex gap-2">
                  <input
                    id="cmd-test"
                    type="text"
                    value={testPhrase}
                    onChange={(e) => setTestPhrase(e.target.value)}
                    placeholder='e.g. "Set speed to 1.5 times" or "Go back thirty seconds"'
                    className="h-9 flex-1 border px-3 text-xs"
                    style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 4 }}
                  />
                  <button type="submit" className="brutal-btn brutal-btn-accent h-9 px-3 text-xs">
                    Run Command
                  </button>
                </div>
              </form>
            </div>

            {commandLog.length > 0 && (
              <div className="border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
                <h3 className="mb-2 text-xs font-semibold tracking-wider uppercase" style={{ color: 'var(--text-muted)' }}>
                  Recent Voice Transcripts
                </h3>
                <div className="max-h-48 space-y-1.5 overflow-y-auto font-mono-tech text-xs">
                  {commandLog.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-2 border-b pb-1" style={{ borderColor: 'var(--border)' }}>
                      <span className="truncate">&ldquo;{entry.transcript}&rdquo;</span>
                      <span style={{ color: entry.suppressedByEcho ? 'var(--warning)' : 'var(--accent)' }}>
                        {entry.action}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <h3 className="mb-3 text-xs font-semibold tracking-wider uppercase" style={{ color: 'var(--accent)' }}>
                Supported Natural Commands
              </h3>
              <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
                {[
                  ['"Start reading" / "Continue"', 'Begin or resume playback'],
                  ['"Stop" / "Pause"', 'Halt immediately & save position'],
                  ['"Read that again" / "Repeat paragraph"', 'Replay sentence or paragraph'],
                  ['"Go back a little" / "Go back 30 seconds"', 'Rewind by interval'],
                  ['"Previous / Next paragraph"', 'Navigate paragraphs'],
                  ['"Go to page 35"', 'Jump to any page number'],
                  ['"Read slower" / "Much faster"', 'Adjust playback rate'],
                  ['"Set speed to 1.5 times" / "Normal speed"', 'Exact speed control'],
                  ['"Where did I stop?" / "Where are we?"', 'Speak current page & section'],
                  ['"What was the last word?"', 'Speak last confirmed word'],
                  ['"Bookmark this" / "Save my position"', 'Save marker or flush position'],
                  ['"Skip this section" / "Read heading"', 'Section navigation'],
                ].map(([phrase, desc]) => (
                  <div key={phrase} className="flex justify-between gap-3 border-b py-1" style={{ borderColor: 'var(--border)' }}>
                    <span className="font-mono-tech font-medium" style={{ color: 'var(--text)' }}>{phrase}</span>
                    <span className="text-right" style={{ color: 'var(--text-muted)' }}>{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: DISPLAY & KEYS */}
        {tab === 'display' && (
          <div className="space-y-5">
            <div className="space-y-4 border p-5" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-medium">Color Theme</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="brutal-btn h-9 px-3 text-xs"
                    style={settings.theme === 'dark' ? { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'var(--accent)' } : undefined}
                    onClick={() => void updateSetting('theme', 'dark')}
                  >
                    <Moon size={14} /> Dark
                  </button>
                  <button
                    type="button"
                    className="brutal-btn h-9 px-3 text-xs"
                    style={settings.theme === 'light' ? { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'var(--accent)' } : undefined}
                    onClick={() => void updateSetting('theme', 'light')}
                  >
                    <Sun size={14} /> Light
                  </button>
                </div>
              </div>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium">UI Font Scale ({Math.round(settings.fontScale * 100)}%)</span>
                <input
                  type="range"
                  min={0.85}
                  max={1.35}
                  step={0.05}
                  value={settings.fontScale}
                  onChange={(e) => void updateSetting('fontScale', Number(e.target.value))}
                  className="tech-slider w-full"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium">Highlight Color:</span>
                {(['red', 'steel', 'slate', 'white'] as HighlightColor[]).map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => void updateSetting('highlightColor', color)}
                    className="brutal-btn px-3 py-1 text-xs capitalize"
                    style={settings.highlightColor === color ? { borderColor: 'var(--accent)', background: 'var(--accent)', color: '#FFFFFF' } : undefined}
                  >
                    {color === 'red' ? 'Energy Red' : color === 'steel' ? 'Steel Blue' : color === 'slate' ? 'Slate Gray' : 'Pure White'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2 border-t pt-4 text-sm sm:grid-cols-2" style={{ borderColor: 'var(--border)' }}>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={settings.highContrast} onChange={(e) => void updateSetting('highContrast', e.target.checked)} />
                  High-contrast accessibility mode
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={settings.highlightEnabled} onChange={(e) => void updateSetting('highlightEnabled', e.target.checked)} />
                  Synchronized highlighting
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={settings.highlightParagraph} onChange={(e) => void updateSetting('highlightParagraph', e.target.checked)} />
                  Highlight paragraph
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={settings.highlightSentence} onChange={(e) => void updateSetting('highlightSentence', e.target.checked)} />
                  Highlight sentence
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={settings.highlightWord} onChange={(e) => void updateSetting('highlightWord', e.target.checked)} />
                  Highlight active word
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={settings.autoScroll} onChange={(e) => void updateSetting('autoScroll', e.target.checked)} />
                  Auto-scroll to spoken text
                </label>
              </div>
            </div>

            <div className="border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <h3 className="mb-3 text-xs font-semibold tracking-wider uppercase" style={{ color: 'var(--accent)' }}>
                Desktop Keyboard Shortcuts
              </h3>
              <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
                {KEYBOARD_SHORTCUTS.map((s) => (
                  <div key={s.keys} className="flex items-center justify-between gap-2 border-b py-1.5" style={{ borderColor: 'var(--border)' }}>
                    <span className="font-mono-tech border px-1.5 py-0.5 text-[11px]" style={{ borderColor: 'var(--border-strong)', borderRadius: 2 }}>
                      {s.keys}
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>{s.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: OFFLINE, BACKUP & SYNC */}
        {tab === 'offline' && (
          <div className="space-y-5">
            <div className="border p-5 space-y-3" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck size={16} style={{ color: 'var(--accent)' }} />
                  Offline Readiness &amp; Storage
                </h2>
                <button type="button" className="brutal-btn h-8 px-2.5 text-xs" onClick={() => void refreshStorageStatus()}>
                  <RefreshCw size={12} /> Refresh
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div className="border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}>
                  <p className="font-mono-tech text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Network</p>
                  <p className="mt-1 flex items-center gap-1.5 font-semibold" style={{ color: online ? 'var(--accent)' : 'var(--warning)' }}>
                    {online ? <Wifi size={14} /> : <WifiOff size={14} />}
                    {online ? 'Online' : 'Offline Mode Active'}
                  </p>
                </div>
                <div className="border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}>
                  <p className="font-mono-tech text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Persistent Storage</p>
                  <p className="mt-1 font-semibold">{storageStatus.persisted ? 'Granted (Protected)' : 'Best-effort'}</p>
                </div>
                <div className="border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}>
                  <p className="font-mono-tech text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Local Quota Used</p>
                  <p className="font-mono-tech mt-1 font-semibold">
                    {formatFileSize(storageStatus.usageBytes)} / {formatFileSize(storageStatus.quotaBytes)}
                  </p>
                </div>
              </div>
            </div>

            <div className="border p-5 space-y-3" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Database size={16} style={{ color: 'var(--accent)' }} />
                Portable Backup &amp; Restore (Cross-Device Stage 2)
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Export reading positions, bookmarks, document metadata, history, and settings as a portable JSON file to move progress between your Windows PC and Android tablet.
              </p>
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={includeTextInBackup}
                  onChange={(e) => setIncludeTextInBackup(e.target.checked)}
                />
                Include cached extracted text pages (larger file)
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="brutal-btn brutal-btn-accent h-10 px-4 text-xs" onClick={() => void handleExport()}>
                  <Download size={14} /> Export Backup JSON
                </button>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void handleImport(f);
                      e.target.value = '';
                    }
                  }}
                />
                <button type="button" className="brutal-btn h-10 px-4 text-xs" onClick={() => backupInputRef.current?.click()}>
                  <Upload size={14} /> Import Backup JSON
                </button>
              </div>
            </div>

            <div className="border p-5 space-y-2" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <h2 className="text-sm font-semibold">Optional Self-Hosted Sync (Stage 3 Adapter)</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {syncStatus.message} EyeGiveUp never transmits data to a third-party cloud service.
              </p>
              <p className="font-mono-tech text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Status: {syncStatus.mode.toUpperCase()} • Configured: {syncStatus.configured ? 'YES' : 'NO'}
              </p>
            </div>

            <div className="border p-5 space-y-3" style={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 4 }}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Local Diagnostic Logs</h2>
                <button
                  type="button"
                  className="brutal-btn h-8 px-2.5 text-xs"
                  onClick={() => void clearLogs().then(() => setLogs([]))}
                >
                  Clear
                </button>
              </div>
              {logs.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No errors or diagnostic events logged.</p>
              ) : (
                <div className="max-h-56 space-y-1 overflow-y-auto font-mono-tech text-[11px]">
                  {logs.map((l, i) => (
                    <div key={l.id ?? i} className="border-b py-1" style={{ borderColor: 'var(--border)' }}>
                      <span style={{ color: l.level === 'error' ? 'var(--danger)' : l.level === 'warn' ? 'var(--warning)' : 'var(--accent)' }}>
                        [{l.level.toUpperCase()}]
                      </span>{' '}
                      <span style={{ color: 'var(--text-muted)' }}>{new Date(l.timestamp).toLocaleTimeString()} ({l.scope}):</span>{' '}
                      <span>{l.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
