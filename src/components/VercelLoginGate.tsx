import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';

export const WEB_SESSION_STORAGE_KEY = 'apex_web_auth_v1';
export const CLIENT_HINT_COOKIE_NAME = 'apex_auth_ok';

function getExpectedWebCredentials(): { user: string; pass: string } {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const user = env.VITE_APEX_AUTH_USER?.trim() || 'admin123';
  const pass = env.VITE_APEX_AUTH_PASS || 'admin123';
  return { user, pass };
}

export function hasAuthenticatedWebSession(): boolean {
  if (Capacitor.isNativePlatform()) {
    return true;
  }
  if (typeof document !== 'undefined') {
    const cookies = document.cookie.split(';');
    for (const raw of cookies) {
      const [k, v] = raw.split('=');
      if (k?.trim() === CLIENT_HINT_COOKIE_NAME && v?.trim() === '1') {
        return true;
      }
    }
  }
  if (typeof window !== 'undefined') {
    try {
      if (window.sessionStorage.getItem(WEB_SESSION_STORAGE_KEY) === 'authenticated') {
        return true;
      }
    } catch {
      // Ignore storage access errors in restricted webviews
    }
  }
  return false;
}

export function verifyWebCredentials(username: string, password: string): boolean {
  const { user, pass } = getExpectedWebCredentials();
  return username.trim() === user && password === pass;
}

export function persistWebAuthSession(): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(WEB_SESSION_STORAGE_KEY, 'authenticated');
    } catch {
      // Ignore storage access errors
    }
  }
  if (typeof document !== 'undefined') {
    const secure =
      typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${CLIENT_HINT_COOKIE_NAME}=1; Path=/; Max-Age=604800; SameSite=Lax${secure}`;
  }
}

export async function clearWebAuthSession(): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(WEB_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
  if (typeof document !== 'undefined') {
    document.cookie = `${CLIENT_HINT_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
  }
  if (typeof fetch !== 'undefined') {
    try {
      await fetch('/__apex_logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Local dev server without middleware: client session already cleared
    }
  }
}

export interface VercelLoginGateProps {
  onAuthenticated: () => void;
}

export const VercelLoginGate: React.FC<VercelLoginGateProps> = ({ onAuthenticated }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const isCoarseTouch =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      // Sync with Vercel Routing Middleware when deployed on Vercel; fall back cleanly on static/dev hosts
      let handledByServer = false;
      if (typeof fetch !== 'undefined') {
        try {
          const res = await fetch('/__apex_login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ username: username.trim(), password }),
          });
          const ct = res.headers.get('content-type') ?? '';
          if (ct.includes('application/json')) {
            handledByServer = true;
            if (res.ok) {
              persistWebAuthSession();
              onAuthenticated();
              return;
            }
            const payload = (await res.json().catch(() => null)) as { error?: string } | null;
            setError(payload?.error || 'Invalid username or password.');
            return;
          }
        } catch {
          handledByServer = false;
        }
      }

      if (!handledByServer) {
        if (verifyWebCredentials(username, password)) {
          persistWebAuthSession();
          onAuthenticated();
          return;
        }
        setError('Invalid username or password.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="vercel-login-backdrop">
      <main className="vercel-login-card" aria-labelledby="apex-login-heading">
        <span className="vercel-login-badge">Restricted Access</span>
        <h1 id="apex-login-heading">APEX SOVEREIGN</h1>
        <p className="vercel-login-subtitle">Sign in to access the Leonida build on Vercel.</p>

        {error && (
          <div className="vercel-login-error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="vercel-login-form" autoComplete="on">
          <div className="vercel-login-field">
            <label htmlFor="apex-login-user">Username</label>
            <input
              id="apex-login-user"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(ev) => setUsername(ev.target.value)}
              required
              autoFocus={!isCoarseTouch}
            />
          </div>

          <div className="vercel-login-field">
            <label htmlFor="apex-login-pass">Password</label>
            <input
              id="apex-login-pass"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(ev) => setPassword(ev.target.value)}
              required
            />
          </div>

          <button type="submit" className="reawaken-btn vercel-login-submit" disabled={submitting}>
            {submitting ? 'SIGNING IN...' : 'SIGN IN'}
          </button>
        </form>
      </main>
    </div>
  );
};
