/**
 * Vercel Routing Middleware — Platform-level login gate for the Vercel web deployment.
 *
 * Protects all routes and static 3D assets on Vercel behind an authenticated session
 * (`admin123` / `admin123` by default, or `APEX_AUTH_USER` / `APEX_AUTH_PASS` if set in
 * Vercel Environment Variables), while leaving `/assets/privacy.html` publicly reachable
 * for Google Play / App Store privacy policy checks and leaving native Capacitor Android/iOS
 * store builds completely unaffected.
 */

export const SESSION_COOKIE_NAME = 'apex_vercel_session';
export const CLIENT_HINT_COOKIE_NAME = 'apex_auth_ok';
export const LOGIN_PATH = '/__apex_login';
export const LOGOUT_PATH = '/__apex_logout';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

export const config = {
  matcher: ['/((?!assets/privacy\\.html|favicon\\.ico|manifest\\.webmanifest).*)'],
};

function readEnv(key: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const val = proc?.env?.[key];
  return val && val.trim().length > 0 ? val.trim() : undefined;
}

function getExpectedCredentials(): { user: string; pass: string; secret: string } {
  const user = readEnv('APEX_AUTH_USER') ?? 'admin123';
  const pass = readEnv('APEX_AUTH_PASS') ?? 'admin123';
  const secret = readEnv('APEX_AUTH_SECRET') ?? `apex-sovereign-vercel-hmac::${user}::${pass}`;
  return { user, pass, secret };
}

function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

async function computeSessionToken(user: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`apex-authenticated:${user}:v1`));
  const bytes = new Uint8Array(sig);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderLoginHtml(errorMessage?: string, nextPath = '/'): string {
  const safeNext = nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/';
  const errorBlock = errorMessage
    ? `<div class="login-error" role="alert">${escapeHtml(errorMessage)}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="robots" content="noindex, nofollow" />
    <title>APEX SOVEREIGN · Sign In</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        min-height: 100dvh;
        background: radial-gradient(circle at 50% 34%, #111c35 0%, #070b16 58%, #03050a 100%);
        color: #f1f5f9;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }
      body {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }
      .login-card {
        width: 100%;
        max-width: 390px;
        background: rgba(12, 16, 30, 0.95);
        border: 1px solid rgba(0, 229, 255, 0.35);
        border-radius: 18px;
        padding: 28px 26px 26px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72), 0 0 36px rgba(0, 229, 255, 0.09);
      }
      .login-badge {
        display: inline-block;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid rgba(56, 189, 248, 0.35);
        background: rgba(0, 229, 255, 0.1);
        color: #7dd3fc;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        margin-bottom: 10px;
      }
      h1 {
        margin: 0 0 6px;
        font-size: 30px;
        font-weight: 800;
        letter-spacing: 0.1em;
        color: #38bdf8;
      }
      .subtitle {
        margin: 0 0 20px;
        font-size: 13px;
        color: #94a3b8;
      }
      .login-error {
        margin: 0 0 16px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid rgba(244, 63, 94, 0.55);
        background: rgba(127, 29, 29, 0.38);
        color: #fecdd3;
        font-size: 13px;
        font-weight: 600;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 14px;
      }
      label {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: #cbd5e1;
      }
      input {
        width: 100%;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.32);
        background: rgba(7, 10, 20, 0.9);
        color: #f8fafc;
        font-size: 15px;
        outline: none;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }
      input:focus {
        border-color: #38bdf8;
        box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.22);
      }
      button {
        width: 100%;
        margin-top: 6px;
        padding: 13px 20px;
        border-radius: 12px;
        border: 2px solid #ffb703;
        background: linear-gradient(135deg, #ffb703, #ff2a85);
        color: #090812;
        font-size: 15px;
        font-weight: 800;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        cursor: pointer;
        box-shadow: 0 0 24px rgba(255, 183, 3, 0.42);
      }
      button:active {
        transform: translateY(1px);
      }
      @media (max-height: 500px) {
        body { padding: 10px; }
        .login-card { padding: 16px 20px; }
        h1 { font-size: 22px; }
        .subtitle { margin-bottom: 12px; }
        .field { margin-bottom: 10px; }
        input { padding: 9px 12px; }
        button { padding: 10px 16px; }
      }
    </style>
  </head>
  <body>
    <main class="login-card">
      <span class="login-badge">Restricted Access</span>
      <h1>APEX SOVEREIGN</h1>
      <p class="subtitle">Sign in to access the Leonida build on Vercel.</p>
      ${errorBlock}
      <form method="POST" action="${LOGIN_PATH}" autocomplete="on">
        <input type="hidden" name="next" value="${escapeHtml(safeNext)}" />
        <div class="field">
          <label for="username">Username</label>
          <input id="username" name="username" type="text" autocomplete="username" required autofocus />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required />
        </div>
        <button type="submit">Sign In</button>
      </form>
    </main>
  </body>
</html>`;
}

export default async function middleware(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  // Keep privacy policy, favicon, and landscape PWA manifest publicly accessible
  if (
    pathname === '/assets/privacy.html' ||
    pathname === '/favicon.ico' ||
    pathname === '/manifest.webmanifest'
  ) {
    return new Response(null, { headers: { 'x-middleware-next': '1' } });
  }

  const isSecure = url.protocol === 'https:';
  const secureFlag = isSecure ? '; Secure' : '';
  const { user: expectedUser, pass: expectedPass, secret } = getExpectedCredentials();
  const validToken = await computeSessionToken(expectedUser, secret);

  // Explicit logout endpoint clears both server & client session cookies
  if (pathname === LOGOUT_PATH) {
    const headers = new Headers({
      Location: '/',
      'Cache-Control': 'no-store',
    });
    headers.append(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secureFlag}`,
    );
    headers.append(
      'Set-Cookie',
      `${CLIENT_HINT_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secureFlag}`,
    );
    return new Response(null, { status: 303, headers });
  }

  // Handle login submission (supports both HTML form POST and JSON fetch from SPA gate)
  if (pathname === LOGIN_PATH && request.method === 'POST') {
    const contentType = request.headers.get('content-type') ?? '';
    let submittedUser = '';
    let submittedPass = '';
    let nextPath = '/';

    if (contentType.includes('application/json')) {
      try {
        const body = (await request.json()) as {
          username?: string;
          password?: string;
          next?: string;
        };
        submittedUser = String(body.username ?? '').trim();
        submittedPass = String(body.password ?? '');
        if (typeof body.next === 'string') nextPath = body.next;
      } catch {
        submittedUser = '';
      }
    } else {
      const params = new URLSearchParams(await request.text());
      submittedUser = (params.get('username') ?? '').trim();
      submittedPass = params.get('password') ?? '';
      nextPath = params.get('next') ?? '/';
    }

    const safeNext =
      nextPath.startsWith('/') && !nextPath.startsWith('//') && nextPath !== LOGIN_PATH
        ? nextPath
        : '/';

    const userOk = timingSafeEqualString(submittedUser, expectedUser);
    const passOk = timingSafeEqualString(submittedPass, expectedPass);

    if (!userOk || !passOk) {
      if (contentType.includes('application/json')) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid username or password.' }), {
          status: 401,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }
      return new Response(renderLoginHtml('Invalid username or password.', safeNext), {
        status: 401,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const headers = new Headers({
      'Cache-Control': 'no-store',
    });
    headers.append(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${validToken}; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}; HttpOnly; SameSite=Lax${secureFlag}`,
    );
    headers.append(
      'Set-Cookie',
      `${CLIENT_HINT_COOKIE_NAME}=1; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}; SameSite=Lax${secureFlag}`,
    );

    if (contentType.includes('application/json')) {
      headers.set('Content-Type', 'application/json; charset=utf-8');
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    headers.set('Location', safeNext);
    return new Response(null, { status: 303, headers });
  }

  // Validate existing session cookie
  const cookies = parseCookies(request.headers.get('cookie'));
  const sessionCookie = cookies[SESSION_COOKIE_NAME] ?? '';
  if (sessionCookie && timingSafeEqualString(sessionCookie, validToken)) {
    return new Response(null, { headers: { 'x-middleware-next': '1' } });
  }

  // Reject unauthenticated static asset/API sub-requests with 401 rather than HTML inside JS/GLB fetches
  const accept = request.headers.get('accept') ?? '';
  const isAssetPath = pathname.startsWith('/assets/') && !accept.includes('text/html');
  if (isAssetPath) {
    return new Response('Unauthorized', {
      status: 401,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const returnTo = `${pathname}${url.search}`;
  return new Response(renderLoginHtml(undefined, returnTo), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
