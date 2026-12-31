import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import {
  fetchMyProfile,
  getSupabaseClient,
  type ProfileRow,
  type User,
} from '../../modules/auth/supabaseClient';
import { EyeGiveUpLogo } from '../Common/BrandLogo';

type VerifyStatus = 'verifying' | 'success' | 'error';

/**
 * Dedicated email-verification landing page routed at `/auth/verified`.
 * Handles Supabase PKCE `?code=...`, implicit `#access_token=...`, and error params cleanly.
 */
export function EmailVerifiedPage() {
  const [status, setStatus] = useState<VerifyStatus>('verifying');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');

  useEffect(() => {
    let mounted = true;

    async function verify() {
      const sb = getSupabaseClient();
      if (!sb) {
        if (!mounted) return;
        setErrorMessage('Authentication backend is not configured in this build.');
        setStatus('error');
        return;
      }

      const url = new URL(window.location.href);
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
      const errorDesc =
        url.searchParams.get('error_description') ||
        hashParams.get('error_description') ||
        url.searchParams.get('error') ||
        hashParams.get('error');

      if (errorDesc) {
        if (!mounted) return;
        setErrorMessage(decodeURIComponent(errorDesc.replace(/\+/g, ' ')));
        setStatus('error');
        return;
      }

      try {
        // Exchange PKCE auth code if present in query string
        const code = url.searchParams.get('code');
        if (code) {
          const { error } = await sb.auth.exchangeCodeForSession(code);
          if (error) throw error;
        }

        // Wait briefly for Supabase client to parse hash tokens if implicit flow was used
        const { data, error } = await sb.auth.getSession();
        if (error) throw error;

        const activeUser = data.session?.user ?? null;
        if (!activeUser) {
          // If the user opened the verification link on another browser/device, Supabase still
          // verified the email on their server before redirecting here.
          if (!mounted) return;
          setStatus('success');
          return;
        }

        const p = await fetchMyProfile(activeUser.id);
        if (!mounted) return;
        setUser(activeUser);
        setProfile(p);
        setStatus('success');

        // Clean sensitive auth tokens/codes out of the browser address bar
        window.history.replaceState({}, document.title, '/auth/verified');
      } catch (err) {
        if (!mounted) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'This confirmation link is invalid or has expired.',
        );
        setStatus('error');
      }
    }

    void verify();
    return () => {
      mounted = false;
    };
  }, []);

  const isAdmin = profile?.role === 'admin';

  return (
    <div
      className="flex min-h-full flex-col"
      style={{ background: '#150B1B', color: '#FFFFFF' }}
    >
      <header
        className="flex h-14 shrink-0 items-center justify-between border-b-2 px-4 md:px-6"
        style={{ background: '#1B2B4B', borderColor: '#3B4963' }}
      >
        <EyeGiveUpLogo size={28} />
        <span className="font-mono-tech text-[10px] tracking-widest uppercase" style={{ color: '#A8ADB7' }}>
          ACCOUNT VERIFICATION
        </span>
      </header>
      <div className="stripe-rule h-1.5 w-full shrink-0" />

      <main className="flex flex-1 items-center justify-center p-6">
        <div
          className="w-full max-w-lg border-2 p-7"
          style={{
            background: '#1B2B4B',
            borderColor: status === 'error' ? '#FF3D0A' : '#A8ADB7',
            boxShadow: '6px 6px 0px #FF3D0A',
          }}
        >
          {status === 'verifying' && (
            <div className="space-y-4 py-6 text-center">
              <Loader2 size={32} className="mx-auto animate-spin" style={{ color: '#FF3D0A' }} />
              <h1 className="font-heading text-2xl font-bold uppercase">Verifying Email…</h1>
              <p className="text-sm" style={{ color: '#A8ADB7' }}>
                Confirming your EyeGiveUp account with Supabase Auth.
              </p>
            </div>
          )}

          {status === 'success' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center"
                  style={{ background: '#FF3D0A', color: '#FFFFFF' }}
                >
                  <CheckCircle2 size={26} />
                </div>
                <div>
                  <p className="font-mono-tech text-[10px] font-semibold tracking-widest uppercase" style={{ color: '#FF3D0A' }}>
                    Verification Complete
                  </p>
                  <h1 className="font-heading text-2xl font-bold uppercase md:text-3xl">
                    You&apos;re All Set
                  </h1>
                </div>
              </div>

              <p className="text-sm leading-relaxed" style={{ color: '#E4E7EC' }}>
                Your email address has been verified. You now have unlimited free access to{' '}
                <strong>EyeGiveUp</strong> — voice-controlled, offline-first PDF reading with no subscriptions and no uploads of your PDFs.
              </p>

              {user && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-2 px-4 py-3 text-xs"
                  style={{ background: '#150B1B', borderColor: '#3B4963' }}
                >
                  <span className="font-mono-tech truncate font-medium">{user.email}</span>
                  <span
                    className="font-mono-tech px-2 py-0.5 text-[10px] font-bold uppercase"
                    style={{
                      background: isAdmin ? '#FF3D0A' : '#1B2B4B',
                      color: '#FFFFFF',
                    }}
                  >
                    {isAdmin ? 'ADMIN' : 'READER'}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href="/"
                  className="brutal-btn brutal-btn-accent h-11 flex-1 px-4 text-xs no-underline"
                >
                  <span>Open EyeGiveUp</span>
                  <ArrowRight size={15} />
                </a>
                {isAdmin && (
                  <a
                    href="/admin"
                    className="brutal-btn h-11 px-4 text-xs no-underline"
                  >
                    <ShieldCheck size={15} />
                    <span>Admin Console</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center border-2"
                  style={{ borderColor: '#FF3D0A', background: 'rgba(255,61,10,0.18)', color: '#FF3D0A' }}
                >
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <p className="font-mono-tech text-[10px] font-semibold tracking-widest uppercase" style={{ color: '#FF3D0A' }}>
                    Verification Error
                  </p>
                  <h1 className="font-heading text-2xl font-bold uppercase">Link Expired or Invalid</h1>
                </div>
              </div>

              <p className="text-sm" style={{ color: '#E4E7EC' }}>
                {errorMessage || 'We could not complete email verification with this link.'}
              </p>
              <p className="text-xs" style={{ color: '#A8ADB7' }}>
                If you already confirmed this email earlier, you can return to EyeGiveUp and sign in directly.
              </p>

              <a
                href="/"
                className="brutal-btn brutal-btn-accent h-11 w-full px-4 text-xs no-underline"
              >
                <span>Back to EyeGiveUp</span>
                <ArrowRight size={15} />
              </a>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
