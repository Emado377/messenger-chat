import { useState, type FormEvent } from 'react';
import { MessageCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { User } from '../types';

const DEMO_USERS = [
  { label: 'Maya Lin', email: 'maya@messenger.demo', color: '#0084ff' },
  { label: 'Alex Rivera', email: 'alex@messenger.demo', color: '#8b5cf6' },
  { label: 'Sara Chen', email: 'sara@messenger.demo', color: '#ec4899' },
  { label: 'Noah Brooks', email: 'noah@messenger.demo', color: '#10b981' },
];

export function AuthScreen({ onAuth }: { onAuth: (token: string, user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('maya@messenger.demo');
  const [password, setPassword] = useState('DemoPass123!');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submitAuth(targetEmail: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { email: targetEmail, password: targetPassword }
          : { email: targetEmail, password: targetPassword, name, username: username || undefined };
      const res = await apiRequest<{ token: string; user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onAuth(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitAuth(email, password);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-blue-50 via-white to-purple-50 px-4 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 md:grid-cols-12">
        <div className="flex flex-col justify-between bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-600 p-8 text-white md:col-span-6">
          <div>
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur">
              <MessageCircle className="h-7 w-7" />
            </div>
            <h1 className="mt-6 text-3xl font-bold tracking-tight">
              Hang out anytime, anywhere.
            </h1>
            <p className="mt-3 text-sm text-blue-100">
              Real-time DMs &amp; group chats, typing indicators, emoji reactions, voice notes, 24h
              stories, read receipts, and live WebRTC video calls — backed by Socket.IO &amp; Neon
              PostgreSQL.
            </p>
          </div>

          <div className="mt-8">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-blue-100">
              1-Click Demo Accounts (try 2 browser tabs!)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_USERS.map((u) => (
                <button
                  key={u.email}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setMode('login');
                    setEmail(u.email);
                    setPassword('DemoPass123!');
                    submitAuth(u.email, 'DemoPass123!');
                  }}
                  className="flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-left text-xs font-medium backdrop-blur transition hover:bg-white/25"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: u.color }}
                  />
                  <span className="truncate">{u.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-8 md:col-span-6">
          <div className="mb-6 flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-950/60 dark:text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Full Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Emado Awal"
                    className="w-full rounded-xl border border-slate-300 bg-transparent px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Username (optional)
                  </label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="emado"
                    className="w-full rounded-xl border border-slate-300 bg-transparent px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none dark:border-slate-700"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-transparent px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none dark:border-slate-700"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-transparent px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none dark:border-slate-700"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
            >
              {loading ? 'Connecting...' : mode === 'login' ? 'Continue to Messenger' : 'Sign Up'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
