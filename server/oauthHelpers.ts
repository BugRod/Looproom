import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export const ALLOWED_PCLOUD_API_HOSTS = new Set<string>([
  'api.pcloud.com',
  'eapi.pcloud.com',
]);

export function resolvePCloudApiHost(
  hostnameParam?: string,
  locationIdParam?: string,
): string {
  if (hostnameParam && ALLOWED_PCLOUD_API_HOSTS.has(hostnameParam.toLowerCase())) {
    return hostnameParam.toLowerCase();
  }
  if (locationIdParam === '2') {
    return 'eapi.pcloud.com';
  }
  return 'api.pcloud.com';
}

export function isValidPCloudContentHost(host: string): boolean {
  return /^[a-z0-9-]+\.pcloud\.com$/i.test(host);
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

export interface PCloudSession {
  accessToken: string;
  apiHost: string;
  email?: string;
  quota?: number;
  usedQuota?: number;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __looproomPendingStates?: Map<string, PendingStateEntry>;
  __looproomSessions?: Map<string, PCloudSession>;
};

const pendingStates = (globalStore.__looproomPendingStates ??= new Map());
const sessions = (globalStore.__looproomSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  return Boolean(originHeader && originHeader === getExpectedOrigin());
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveSession(
  sessionId: string,
  data: Omit<PCloudSession, 'expiresAt'>,
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, { ...data, expiresAt: now + SESSION_TTL_MS });
}

export function getSession(sessionId: string | undefined): PCloudSession | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusTitle = success ? 'Connected to pCloud' : 'Connection failed';
  const statusText = success
    ? 'Authentication successful. This window will close automatically.'
    : 'Authentication could not be completed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${statusTitle}</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0E0F12; color: #F4F3EF; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; }
      p { color: #9A9DA6; font-size: 14px; max-width: 340px; line-height: 1.5; }
      h1 { font-size: 18px; font-weight: 600; margin-bottom: 8px; }
    </style>
  </head>
  <body>
    <main>
      <h1>${statusTitle}</h1>
      <p>${statusText}</p>
    </main>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}
