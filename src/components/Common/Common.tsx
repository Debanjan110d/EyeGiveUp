import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useAppStore } from '../../stores/appStore';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error: Error): void {
    console.error('[EyeGiveUp:ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center p-6" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
          <div className="max-w-md border p-6" style={{ borderColor: 'var(--danger)', background: 'var(--surface)', borderRadius: 4 }}>
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--danger)' }}>
              <AlertTriangle size={18} />
              <span>Application Error</span>
            </div>
            <p className="mb-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
              {this.state.message}
            </p>
            <p className="mb-4 text-xs" style={{ color: 'var(--text-muted)' }}>
              Your imported PDFs and saved reading positions are safely stored in local IndexedDB.
            </p>
            <button
              type="button"
              className="brutal-btn brutal-btn-accent px-4 py-2 text-sm"
              onClick={() => window.location.reload()}
            >
              Reload EyeGiveUp
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ToastContainer() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 bottom-24 z-50 flex w-[min(360px,calc(100vw-32px))] flex-col gap-2"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => {
        const Icon =
          t.tone === 'success' ? CheckCircle2 : t.tone === 'warning' || t.tone === 'error' ? AlertTriangle : Info;
        const borderColor =
          t.tone === 'success'
            ? 'var(--accent)'
            : t.tone === 'warning'
              ? 'var(--warning)'
              : t.tone === 'error'
                ? 'var(--danger)'
                : 'var(--border-strong)';
        const iconColor =
          t.tone === 'success'
            ? 'var(--accent)'
            : t.tone === 'warning'
              ? 'var(--warning)'
              : t.tone === 'error'
                ? 'var(--danger)'
                : 'var(--info)';

        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-2.5 border p-3 text-xs"
            style={{
              background: 'var(--surface-elevated)',
              borderColor,
              color: 'var(--text)',
              borderRadius: 4,
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <Icon size={16} style={{ color: iconColor, flexShrink: 0, marginTop: 1 }} />
            <span className="flex-1 leading-snug">{t.text}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              className="opacity-65 hover:opacity-100"
              onClick={() => dismiss(t.id)}
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  extraCheckbox?: { label: string; checked: boolean; onChange: (checked: boolean) => void };
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = false,
  extraCheckbox,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.65)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div
        className="w-full max-w-md border p-5"
        style={{ background: 'var(--surface)', borderColor: 'var(--border-strong)', borderRadius: 4 }}
      >
        <h2 id="confirm-modal-title" className="mb-2 text-base font-semibold">
          {title}
        </h2>
        <p className="mb-4 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </p>
        {extraCheckbox && (
          <label className="mb-4 flex cursor-pointer items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={extraCheckbox.checked}
              onChange={(e) => extraCheckbox.onChange(e.target.checked)}
            />
            <span>{extraCheckbox.label}</span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="brutal-btn px-3.5 py-2 text-xs" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={`brutal-btn px-3.5 py-2 text-xs ${danger ? 'brutal-btn-danger' : 'brutal-btn-accent'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
