import { useState } from 'react';
import { CheckCircle2, Cloud, LogOut, Shield, User, X } from 'lucide-react';
import {
  getSupabaseClient,
  isAuthConfigured,
  fetchMyProfile,
  touchLastSeen,
} from '../../modules/auth/supabaseClient';
import { useAppStore } from '../../stores/appStore';

export function AuthModal() {
  const open = useAppStore((s) => s.authModalOpen);
  const authGateRequired = useAppStore((s) => s.authGateRequired);
  const guestUsesUsed = useAppStore((s) => s.guestUsesUsed);
  const guestUsesMax = useAppStore((s) => s.guestUsesMax);
  const authUser = useAppStore((s) => s.authUser);
  const authProfile = useAppStore((s) => s.authProfile);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setAuthState = useAppStore((s) => s.setAuthState);
  const syncProgressToCloud = useAppStore((s) => s.syncProgressToCloud);
  const addToast = useAppStore((s) => s.addToast);

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!open) return null;

  const isLocked = authGateRequired && !authUser;

  const close = () => {
    if (isLocked) return;
    setError(null);
    setInfo(null);
    setAuthModalOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const sb = getSupabaseClient();
    if (!sb) {
      setError('Authentication backend is not configured in this build.');
      return;
    }

    if (!email.trim() || password.length < 6) {
      setError('Enter a valid email address and a password with at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const redirectBase =
          typeof window !== 'undefined' && window.location.hostname === 'localhost'
            ? window.location.origin
            : 'https://eyegiveup.vercel.app';
        const { data, error: err } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${redirectBase}/auth/verified`,
          },
        });
        if (err) throw err;
        if (data.session && data.user) {
          const profile = await fetchMyProfile(data.user.id);
          setAuthState(data.user, profile);
          addToast('success', 'Account created! You are now signed in.');
          close();
        } else {
          setInfo(
            'Account created! Check your email inbox to confirm your address, then sign in.',
          );
          setMode('login');
        }
      } else {
        const { data, error: err } = await sb.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        if (data.user) {
          await touchLastSeen(data.user.id);
          const profile = await fetchMyProfile(data.user.id);
          setAuthState(data.user, profile);
          addToast('success', `Signed in as ${data.user.email ?? 'reader'}.`);
          close();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.auth.signOut();
    }
    setAuthState(null, null);
    addToast('info', 'Signed out. Local offline PDFs remain available on this device.');
    close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(21, 11, 27, 0.85)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="w-full max-w-md border-2 p-6"
        style={{
          background: 'var(--surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: '6px 6px 0px #FF3D0A',
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-4 border-b-2 pb-3" style={{ borderColor: 'var(--border)' }}>
          <div>
            <p className="font-mono-tech text-[10px] font-semibold tracking-widest uppercase" style={{ color: 'var(--accent)' }}>
              {authUser
                ? 'Account Active'
                : isLocked
                  ? `Free Trial Ended (${guestUsesUsed}/${guestUsesMax})`
                  : `Free Trial (${Math.max(0, guestUsesMax - guestUsesUsed)}/${guestUsesMax} Left)`}
            </p>
            <h2 id="auth-modal-title" className="font-heading text-xl font-bold uppercase">
              {authUser
                ? 'Reader Profile'
                : isLocked
                  ? 'Sign In to Continue'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
            </h2>
          </div>
          {!isLocked && (
            <button type="button" className="brutal-btn h-8 w-8 p-0" aria-label="Close modal" onClick={close}>
              <X size={15} />
            </button>
          )}
        </div>

        {!isAuthConfigured ? (
          <div className="space-y-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <p>
              Optional cloud accounts are not configured in this build. EyeGiveUp continues working 100% offline using local IndexedDB storage.
            </p>
          </div>
        ) : authUser ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 border-2 p-3.5" style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}>
              <div className="flex h-10 w-10 items-center justify-center" style={{ background: 'var(--accent)', color: '#FFFFFF' }}>
                <User size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{authProfile?.display_name || authUser.email}</p>
                <p className="font-mono-tech truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                  {authUser.email}
                </p>
              </div>
              <span
                className="font-mono-tech border px-2 py-0.5 text-[10px] uppercase"
                style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
              >
                {authProfile?.role ?? 'user'}
              </span>
            </div>

            <div className="flex items-start gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Shield size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <span>
                Your PDF files stay strictly on this device. Optional sync uploads only document fingerprints, titles, and page progress.
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="brutal-btn brutal-btn-accent h-10 flex-1 px-3 text-xs"
                onClick={() => void syncProgressToCloud()}
              >
                <Cloud size={14} /> Sync Progress Now
              </button>
              <button
                type="button"
                className="brutal-btn brutal-btn-danger h-10 px-4 text-xs"
                onClick={() => void handleSignOut()}
              >
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 border-2" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfo(null);
                }}
                className="py-2 text-xs font-bold uppercase"
                style={{
                  background: mode === 'login' ? 'var(--accent)' : 'var(--bg)',
                  color: mode === 'login' ? '#FFFFFF' : 'var(--text-muted)',
                }}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setInfo(null);
                }}
                className="py-2 text-xs font-bold uppercase"
                style={{
                  background: mode === 'signup' ? 'var(--accent)' : 'var(--bg)',
                  color: mode === 'signup' ? '#FFFFFF' : 'var(--text-muted)',
                }}
              >
                Sign Up
              </button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="font-mono-tech uppercase" style={{ color: 'var(--text-muted)' }}>
                  Email Address
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@university.edu"
                  className="h-10 w-full border-2 px-3 text-sm"
                  style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-mono-tech uppercase" style={{ color: 'var(--text-muted)' }}>
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="h-10 w-full border-2 px-3 text-sm"
                  style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
                />
              </label>
            </div>

            {error && (
              <p className="border-2 p-2.5 text-xs" style={{ borderColor: 'var(--accent)', background: 'var(--accent-muted)', color: '#FFFFFF' }}>
                {error}
              </p>
            )}

            {info && (
              <p className="flex items-start gap-2 border-2 p-2.5 text-xs" style={{ borderColor: '#FFFFFF', background: 'var(--bg)', color: '#FFFFFF' }}>
                <CheckCircle2 size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span>{info}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="brutal-btn brutal-btn-accent h-11 w-full text-xs"
            >
              {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Free Account'}
            </button>

            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {isLocked
                ? 'Your 2 free guest tries are complete. Create a 100% free account (powered by Supabase Auth) to unlock unlimited reading — no credit card, and your PDFs always stay local on your device.'
                : 'Powered by Supabase Auth (100% free). Guests get 2 free tries; sign in or sign up free for unlimited reading. PDFs never leave your device.'}
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
