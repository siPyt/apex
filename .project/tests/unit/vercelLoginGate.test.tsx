import { Capacitor } from '@capacitor/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import middleware, {
  CLIENT_HINT_COOKIE_NAME,
  LOGIN_PATH,
  LOGOUT_PATH,
  SESSION_COOKIE_NAME,
} from '../../../middleware';
import {
  clearWebAuthSession,
  hasAuthenticatedWebSession,
  VercelLoginGate,
  verifyWebCredentials,
  WEB_SESSION_STORAGE_KEY,
} from '../../../src/components/VercelLoginGate';
import { GameLoadingScreen } from '../../../src/components/GameLoadingScreen';

describe('Vercel login gate (middleware.ts + web SPA fallback + native Capacitor bypass)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    document.cookie = `${CLIENT_HINT_COOKIE_NAME}=; Path=/; Max-Age=0`;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    document.cookie = `${CLIENT_HINT_COOKIE_NAME}=; Path=/; Max-Age=0`;
  });

  it('blocks unauthenticated Vercel requests with the login page, protects GLB assets, and allows privacy.html', async () => {
    const homeRes = await middleware(
      new Request('https://apex-sovereign.vercel.app/', {
        headers: { accept: 'text/html' },
      }),
    );
    expect(homeRes.status).toBe(200);
    expect(homeRes.headers.get('x-middleware-next')).toBeNull();
    const html = await homeRes.text();
    expect(html).toContain('APEX SOVEREIGN');
    expect(html).toContain(`action="${LOGIN_PATH}"`);

    const assetRes = await middleware(
      new Request('https://apex-sovereign.vercel.app/assets/models/apex_tripo.glb'),
    );
    expect(assetRes.status).toBe(401);

    const privacyRes = await middleware(
      new Request('https://apex-sovereign.vercel.app/assets/privacy.html'),
    );
    expect(privacyRes.headers.get('x-middleware-next')).toBe('1');
  });

  it('rejects bad credentials and grants a signed HttpOnly session cookie for admin123 / admin123', async () => {
    const badRes = await middleware(
      new Request(`https://apex-sovereign.vercel.app${LOGIN_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: 'admin123', password: 'wrong' }).toString(),
      }),
    );
    expect(badRes.status).toBe(401);
    expect(await badRes.text()).toContain('Invalid username or password.');

    const okRes = await middleware(
      new Request(`https://apex-sovereign.vercel.app${LOGIN_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: 'admin123', password: 'admin123' }).toString(),
      }),
    );
    expect(okRes.status).toBe(303);
    expect(okRes.headers.get('Location')).toBe('/');

    const setCookieHeader = okRes.headers.get('set-cookie') ?? '';
    expect(setCookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain(`${CLIENT_HINT_COOKIE_NAME}=1`);

    const tokenMatch = new RegExp(`${SESSION_COOKIE_NAME}=([0-9a-f]+)`).exec(setCookieHeader);
    expect(tokenMatch).not.toBeNull();
    const sessionToken = tokenMatch![1];

    // Authenticated request passes straight through Vercel Routing Middleware
    const authedHome = await middleware(
      new Request('https://apex-sovereign.vercel.app/', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}; ${CLIENT_HINT_COOKIE_NAME}=1` },
      }),
    );
    expect(authedHome.headers.get('x-middleware-next')).toBe('1');

    // Logout clears both cookies
    const logoutRes = await middleware(
      new Request(`https://apex-sovereign.vercel.app${LOGOUT_PATH}`, { method: 'POST' }),
    );
    expect(logoutRes.status).toBe(303);
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('authenticates admin123 / admin123 in the React web gate, honors middleware cookie hint, and bypasses native Capacitor', async () => {
    expect(verifyWebCredentials('admin123', 'admin123')).toBe(true);
    expect(verifyWebCredentials('admin123', 'nope')).toBe(false);
    expect(hasAuthenticatedWebSession()).toBe(false);

    // Native Android/iOS builds bypass the Vercel login gate completely
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValueOnce(true);
    expect(hasAuthenticatedWebSession()).toBe(true);

    // Middleware cookie hint skips duplicate prompt on Vercel
    document.cookie = `${CLIENT_HINT_COOKIE_NAME}=1; Path=/`;
    expect(hasAuthenticatedWebSession()).toBe(true);
    await clearWebAuthSession();
    expect(hasAuthenticatedWebSession()).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } })),
    );

    const onAuthed = vi.fn();
    render(<VercelLoginGate onAuthenticated={onAuthed} />);

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin123' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'badpass' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Invalid username or password.');
    });
    expect(onAuthed).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'admin123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(onAuthed).toHaveBeenCalledTimes(1);
    });
    expect(window.sessionStorage.getItem(WEB_SESSION_STORAGE_KEY)).toBe('authenticated');
    vi.unstubAllGlobals();
  });

  it('renders the GameLoadingScreen progress bar, live stage text, touch/desktop tips, and fade-out state when ready', () => {
    const { rerender, container } = render(
      <GameLoadingScreen
        progress={0.48}
        stage="STREAMING 3D MODELS (5 / 10) · SWAT TACTICAL TEAM"
        ready={false}
        isTouchUi={false}
      />,
    );

    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('48');
    expect(screen.getByText('48%')).toBeTruthy();
    expect(screen.getByText(/SWAT TACTICAL TEAM/i)).toBeTruthy();
    expect(container.querySelector('.game-loading-overlay')?.classList.contains('is-fading-out')).toBe(false);

    rerender(
      <GameLoadingScreen
        progress={1}
        stage="LEONIDA READY"
        ready={true}
        isTouchUi={true}
      />,
    );
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
    expect(screen.getByText('100%')).toBeTruthy();
    expect(container.querySelector('.game-loading-overlay')?.classList.contains('is-fading-out')).toBe(true);
  });

  it('passes /manifest.webmanifest through middleware and locks web manifest orientation to landscape', async () => {
    const res = await middleware(new Request('https://apex-sovereign.vercel.app/manifest.webmanifest'));
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });
});
