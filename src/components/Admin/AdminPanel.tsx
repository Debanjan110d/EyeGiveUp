import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  fetchMyProfile,
  getSupabaseClient,
  isAuthConfigured,
  type AdminAuditLogRow,
  type ProfileRow,
  type User,
} from '../../modules/auth/supabaseClient';
import { EyeGiveUpLogo } from '../Common/BrandLogo';

/**
 * Standalone Admin Console served strictly at `/admin`.
 * Intentionally NOT linked anywhere in the main webpage UI.
 * All data queries are enforced server-side by Supabase Row-Level Security (`private.is_admin()`).
 */
export function AdminPanel() {
  const [checking, setChecking] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [users, setUsers] = useState<ProfileRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRow[]>([]);
  const [dataError, setDataError] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  const loadAdminData = useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const [profilesRes, logsRes] = await Promise.all([
        sb
          .from('profiles')
          .select('id, email, display_name, role, created_at, last_seen_at')
          .order('created_at', { ascending: false })
          .limit(200),
        sb
          .from('admin_audit_logs')
          .select('id, admin_id, action, target, created_at')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);
      if (profilesRes.error) throw profilesRes.error;
      if (logsRes.error) throw logsRes.error;
      setUsers((profilesRes.data ?? []) as ProfileRow[]);
      setAuditLogs((logsRes.data ?? []) as AdminAuditLogRow[]);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load admin records.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb) {
      setChecking(false);
      return;
    }
    const { data } = await sb.auth.getSession();
    const activeUser = data.session?.user ?? null;
    setUser(activeUser);
    if (activeUser) {
      const p = await fetchMyProfile(activeUser.id);
      setProfile(p);
      if (p?.role === 'admin') {
        await loadAdminData();
      }
    } else {
      setProfile(null);
    }
    setChecking(false);
  }, [loadAdminData]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const sb = getSupabaseClient();
    if (!sb) {
      setAuthError('Supabase credentials are not configured.');
      return;
    }
    setSubmitting(true);
    try {
      const { data, error } = await sb.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      if (data.user) {
        setUser(data.user);
        const p = await fetchMyProfile(data.user.id);
        setProfile(p);
        if (p?.role === 'admin') {
          await sb.from('admin_audit_logs').insert({
            admin_id: data.user.id,
            action: 'ADMIN_SIGN_IN',
            target: data.user.email ?? '',
          });
          await loadAdminData();
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setUser(null);
    setProfile(null);
    setUsers([]);
    setAuditLogs([]);
  };

  const goToMainApp = () => {
    window.location.href = '/';
  };

  return (
    <div
      className="flex min-h-full flex-col overflow-y-auto"
      style={{ background: '#150B1B', color: '#FFFFFF' }}
    >
      {/* Top admin chrome */}
      <header
        className="flex h-14 shrink-0 items-center justify-between border-b-2 px-4 md:px-6"
        style={{ background: '#1B2B4B', borderColor: '#3B4963' }}
      >
        <div className="flex items-center gap-3">
          <EyeGiveUpLogo size={26} />
          <span
            className="font-mono-tech px-2 py-0.5 text-[10px] font-bold tracking-widest uppercase"
            style={{ background: '#FF3D0A', color: '#FFFFFF' }}
          >
            ADMIN CONSOLE
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" className="brutal-btn h-8 px-3 text-xs" onClick={goToMainApp}>
            <ArrowLeft size={13} /> Main App
          </button>
          {user && (
            <button type="button" className="brutal-btn brutal-btn-danger h-8 px-3 text-xs" onClick={() => void handleSignOut()}>
              <LogOut size={13} /> Sign Out
            </button>
          )}
        </div>
      </header>
      <div className="stripe-rule h-1.5 w-full shrink-0" />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col p-6">
        {!isAuthConfigured ? (
          <div className="my-auto border-2 p-6" style={{ background: '#1B2B4B', borderColor: '#FF3D0A' }}>
            <h1 className="font-heading text-xl font-bold uppercase">Backend Not Configured</h1>
            <p className="mt-2 text-sm" style={{ color: '#A8ADB7' }}>
              Set <code className="font-mono-tech text-white">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono-tech text-white">VITE_SUPABASE_PUBLISHABLE_KEY</code> to enable the secured admin console.
            </p>
          </div>
        ) : checking ? (
          <div className="my-auto text-center font-mono-tech text-xs tracking-widest uppercase" style={{ color: '#A8ADB7' }}>
            Verifying admin session…
          </div>
        ) : !user ? (
          /* Admin Login Gate */
          <div
            className="mx-auto my-auto w-full max-w-md border-2 p-6"
            style={{ background: '#1B2B4B', borderColor: '#A8ADB7', boxShadow: '6px 6px 0px #FF3D0A' }}
          >
            <div className="mb-5 flex items-center gap-3 border-b-2 pb-4" style={{ borderColor: '#3B4963' }}>
              <div className="flex h-10 w-10 items-center justify-center" style={{ background: '#FF3D0A' }}>
                <Lock size={18} />
              </div>
              <div>
                <h1 className="font-heading text-xl font-bold uppercase">Restricted Admin Access</h1>
                <p className="font-mono-tech text-[11px]" style={{ color: '#A8ADB7' }}>
                  Server-verified role via Supabase RLS
                </p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <label className="block space-y-1 text-xs">
                <span className="font-mono-tech uppercase" style={{ color: '#A8ADB7' }}>Admin Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-10 w-full border-2 px-3 text-sm"
                  style={{ background: '#150B1B', borderColor: '#3B4963', color: '#FFFFFF' }}
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-mono-tech uppercase" style={{ color: '#A8ADB7' }}>Password</span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full border-2 px-3 text-sm"
                  style={{ background: '#150B1B', borderColor: '#3B4963', color: '#FFFFFF' }}
                />
              </label>

              {authError && (
                <p className="border-2 p-2.5 text-xs" style={{ borderColor: '#FF3D0A', background: 'rgba(255,61,10,0.18)' }}>
                  {authError}
                </p>
              )}

              <button type="submit" disabled={submitting} className="brutal-btn brutal-btn-accent h-11 w-full text-xs">
                {submitting ? 'Verifying…' : 'Enter Admin Console'}
              </button>
            </form>
          </div>
        ) : profile?.role !== 'admin' ? (
          /* Strict Access Denied for Non-Admin Users */
          <div
            className="mx-auto my-auto max-w-lg border-2 p-6"
            style={{ background: '#1B2B4B', borderColor: '#FF3D0A', boxShadow: '6px 6px 0px #0B050F' }}
          >
            <div className="mb-3 flex items-center gap-2" style={{ color: '#FF3D0A' }}>
              <ShieldAlert size={22} />
              <h1 className="font-heading text-xl font-bold uppercase">403 — Access Denied</h1>
            </div>
            <p className="text-sm" style={{ color: '#E4E7EC' }}>
              Signed in as <strong className="font-mono-tech">{user.email}</strong> (role:{' '}
              <code className="font-mono-tech">{profile?.role ?? 'user'}</code>). This console requires an administrator role enforced in Postgres.
            </p>
            <p className="mt-3 text-xs" style={{ color: '#A8ADB7' }}>
              To promote the owner account, run this in your Supabase SQL Editor:
            </p>
            <pre
              className="font-mono-tech mt-2 overflow-x-auto border-2 p-3 text-[11px]"
              style={{ background: '#150B1B', borderColor: '#3B4963' }}
            >{`update public.profiles\nset role = 'admin'\nwhere email = '${user.email ?? 'you@example.com'}';`}</pre>
            <div className="mt-4 flex gap-2">
              <button type="button" className="brutal-btn brutal-btn-accent h-9 px-4 text-xs" onClick={() => void refreshSession()}>
                Re-check Role
              </button>
              <button type="button" className="brutal-btn h-9 px-4 text-xs" onClick={() => void handleSignOut()}>
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          /* Verified Admin Dashboard */
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b-2 pb-4" style={{ borderColor: '#3B4963' }}>
              <div>
                <p className="font-mono-tech mb-1 flex items-center gap-1.5 text-[11px] uppercase" style={{ color: '#FF3D0A' }}>
                  <ShieldCheck size={13} /> Verified Administrator • {profile.email}
                </p>
                <h1 className="font-heading text-3xl font-bold uppercase">EyeGiveUp Admin</h1>
              </div>
              <button
                type="button"
                disabled={loadingData}
                className="brutal-btn brutal-btn-accent h-10 px-4 text-xs"
                onClick={() => void loadAdminData()}
              >
                <RefreshCw size={14} className={loadingData ? 'animate-spin' : ''} /> Refresh Data
              </button>
            </div>

            {dataError && (
              <div className="border-2 p-3 text-xs" style={{ borderColor: '#FF3D0A', background: 'rgba(255,61,10,0.18)' }}>
                {dataError}
              </div>
            )}

            {/* Real metrics from Postgres */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="border-2 p-4" style={{ background: '#1B2B4B', borderColor: '#3B4963' }}>
                <p className="font-mono-tech flex items-center gap-1.5 text-[10px] tracking-widest uppercase" style={{ color: '#A8ADB7' }}>
                  <Users size={13} /> Registered Users
                </p>
                <p className="font-heading mt-1 text-3xl font-bold">{users.length}</p>
              </div>
              <div className="border-2 p-4" style={{ background: '#1B2B4B', borderColor: '#3B4963' }}>
                <p className="font-mono-tech flex items-center gap-1.5 text-[10px] tracking-widest uppercase" style={{ color: '#A8ADB7' }}>
                  <ShieldCheck size={13} /> Admin Accounts
                </p>
                <p className="font-heading mt-1 text-3xl font-bold" style={{ color: '#FF3D0A' }}>
                  {users.filter((u) => u.role === 'admin').length}
                </p>
              </div>
              <div className="border-2 p-4" style={{ background: '#1B2B4B', borderColor: '#3B4963' }}>
                <p className="font-mono-tech flex items-center gap-1.5 text-[10px] tracking-widest uppercase" style={{ color: '#A8ADB7' }}>
                  <Activity size={13} /> Audit Events
                </p>
                <p className="font-heading mt-1 text-3xl font-bold">{auditLogs.length}</p>
              </div>
            </div>

            {/* Users Table */}
            <section className="border-2" style={{ background: '#1B2B4B', borderColor: '#3B4963' }}>
              <div className="border-b-2 px-4 py-3" style={{ borderColor: '#3B4963' }}>
                <h2 className="font-heading text-base font-bold uppercase">Registered Accounts</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead style={{ background: '#150B1B', color: '#A8ADB7' }}>
                    <tr className="font-mono-tech uppercase">
                      <th className="px-4 py-2.5">Email</th>
                      <th className="px-4 py-2.5">Display Name</th>
                      <th className="px-4 py-2.5">Role</th>
                      <th className="px-4 py-2.5">Joined</th>
                      <th className="px-4 py-2.5">Last Seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center" style={{ color: '#A8ADB7' }}>
                          No registered accounts yet.
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => (
                        <tr key={u.id} className="border-t" style={{ borderColor: '#3B4963' }}>
                          <td className="font-mono-tech px-4 py-2.5 font-medium">{u.email}</td>
                          <td className="px-4 py-2.5">{u.display_name || '—'}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className="font-mono-tech px-1.5 py-0.5 text-[10px] font-bold uppercase"
                              style={{
                                background: u.role === 'admin' ? '#FF3D0A' : '#150B1B',
                                color: '#FFFFFF',
                              }}
                            >
                              {u.role}
                            </span>
                          </td>
                          <td className="font-mono-tech px-4 py-2.5" style={{ color: '#A8ADB7' }}>
                            {new Date(u.created_at).toLocaleDateString()}
                          </td>
                          <td className="font-mono-tech px-4 py-2.5" style={{ color: '#A8ADB7' }}>
                            {new Date(u.last_seen_at).toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Audit Log */}
            <section className="border-2" style={{ background: '#1B2B4B', borderColor: '#3B4963' }}>
              <div className="border-b-2 px-4 py-3" style={{ borderColor: '#3B4963' }}>
                <h2 className="font-heading text-base font-bold uppercase">Admin Audit Log</h2>
              </div>
              <div className="max-h-64 overflow-y-auto p-4 font-mono-tech text-xs">
                {auditLogs.length === 0 ? (
                  <p style={{ color: '#A8ADB7' }}>No audit entries recorded yet.</p>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="flex flex-wrap justify-between gap-2 border-b py-1.5" style={{ borderColor: '#3B4963' }}>
                      <span>
                        <strong style={{ color: '#FF3D0A' }}>{log.action}</strong> {log.target}
                      </span>
                      <span style={{ color: '#A8ADB7' }}>{new Date(log.created_at).toLocaleString()}</span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
