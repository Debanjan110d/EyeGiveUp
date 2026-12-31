export interface ShortcutSpec {
  keys: string;
  label: string;
  action: string;
}

export const KEYBOARD_SHORTCUTS: ShortcutSpec[] = [
  { keys: 'Space', label: 'Play / Pause', action: 'Toggle reading playback' },
  { keys: 'S', label: 'Stop', action: 'Stop reading immediately and save position' },
  { keys: '← / →', label: 'Rewind / Forward', action: 'Seek back or forward by short interval' },
  { keys: 'Shift + ← / →', label: 'Prev / Next Sentence', action: 'Step one sentence backward or forward' },
  { keys: '↑ / ↓', label: 'Prev / Next Paragraph', action: 'Jump to previous or next paragraph' },
  { keys: 'PgUp / PgDn', label: 'Prev / Next Page', action: 'Turn PDF page' },
  { keys: '[ / ]', label: 'Slower / Faster', action: 'Decrease or increase speech speed by 0.25x' },
  { keys: 'B', label: 'Bookmark', action: 'Create bookmark at current position' },
  { keys: 'F', label: 'Distraction-Free', action: 'Toggle distraction-free audio reading mode' },
  { keys: 'M', label: 'Toggle Mic', action: 'Turn voice command microphone on or off' },
  { keys: 'Ctrl + Shift + Space', label: 'Push-to-Talk', action: 'Hold to speak a command in Push-to-Talk mode' },
];

export function clampSpeed(speed: number): number {
  return Math.max(0.5, Math.min(3.0, Math.round(speed * 100) / 100));
}

export const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0] as const;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeDate(timestamp: number): string {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
