import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  handleCastUpgrade,
  initCastWebSocketHub,
  registerCastRoutes,
} from './server/castHub.ts';
import {
  bindSocialPCloudHost,
  handleSocialUpgrade,
  initSocialPCloudFromEnv,
  registerSocialRoutes,
} from './server/socialHub.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSession,
  getRedirectUri,
  getSession,
  isAllowedRequestOrigin,
  isValidPCloudContentHost,
  renderOAuthCallbackHtml,
  resolvePCloudApiHost,
  saveSession,
} from './server/oauthHelpers.ts';

dotenv.config();

const PCLOUD_AUTHORIZE_URL = 'https://my.pcloud.com/oauth2/authorize';
const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.flac',
  '.ogg',
  '.m4a',
  '.aac',
  '.opus',
  '.webm',
]);
const MANIFEST_FILENAME = 'looproom-library.json';
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

interface PCloudEntry {
  name?: string;
  isfolder?: boolean;
  fileid?: number;
  folderid?: number;
  size?: number;
  contenttype?: string;
  modified?: string;
  contents?: PCloudEntry[];
}

interface PCloudFolderSummary {
  folderid: number;
  name: string;
  path: string;
}

interface PCloudAudioItem {
  fileid: number;
  name: string;
  folderPath: string;
  size: number;
  contentType: string;
  modified: string;
}

function parseFolderId(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return 0;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 0) return null;
  return num;
}

function parseFileId(raw: unknown): number | null {
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

function collectAudioFiles(
  entry: PCloudEntry,
  parentPath: string,
  out: PCloudAudioItem[],
): void {
  if (!entry.contents || !Array.isArray(entry.contents)) return;
  for (const child of entry.contents) {
    const childName = typeof child.name === 'string' ? child.name : '';
    if (!childName) continue;
    if (child.isfolder) {
      const nextPath = parentPath === '/' ? `/${childName}` : `${parentPath}/${childName}`;
      collectAudioFiles(child, nextPath, out);
    } else if (typeof child.fileid === 'number') {
      const ext = path.extname(childName).toLowerCase();
      const ct = typeof child.contenttype === 'string' ? child.contenttype : '';
      if (AUDIO_EXTENSIONS.has(ext) || ct.startsWith('audio/')) {
        out.push({
          fileid: child.fileid,
          name: childName,
          folderPath: parentPath,
          size: typeof child.size === 'number' ? child.size : 0,
          contentType: ct || 'audio/mpeg',
          modified: typeof child.modified === 'string' ? child.modified : '',
        });
      }
    }
  }
}

function collectFolders(
  entry: PCloudEntry,
  parentPath: string,
  out: PCloudFolderSummary[],
  depth: number,
): void {
  if (depth > 3 || !entry.contents || !Array.isArray(entry.contents)) return;
  for (const child of entry.contents) {
    if (!child.isfolder || typeof child.folderid !== 'number' || typeof child.name !== 'string') {
      continue;
    }
    const nextPath = parentPath === '/' ? `/${child.name}` : `${parentPath}/${child.name}`;
    out.push({
      folderid: child.folderid,
      name: child.name,
      path: nextPath,
    });
    collectFolders(child, nextPath, out, depth + 1);
  }
}

async function pcloudApiJson<T>(
  apiHost: string,
  endpoint: string,
  accessToken: string,
  query: Record<string, string>,
): Promise<T> {
  const url = new URL(`https://${apiHost}/${endpoint}`);
  for (const [k, v] of Object.entries(query)) {
    url.searchParams.set(k, v);
  }
  const resp = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!resp.ok) {
    throw new Error(`pCloud API responded with HTTP ${resp.status}`);
  }
  return (await resp.json()) as T;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function requirePCloudSession(req: Request, res: Response) {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) {
    res.status(401).json({ error: 'Not connected to pCloud.' });
    return null;
  }
  return session;
}

// 1. Return pCloud OAuth authorize URL and set CSRF nonce cookie
app.get('/api/auth/pcloud/url', (_req, res) => {
  const clientId = process.env['PCLOUD_CLIENT_ID'];
  const clientSecret = process.env['PCLOUD_CLIENT_SECRET'];
  if (!clientId || !clientSecret) {
    res.status(503).json({
      configured: false,
      error:
        'PCLOUD_CLIENT_ID and PCLOUD_CLIENT_SECRET are not configured yet in Settings > Secrets.',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getRedirectUri('/auth/callback'),
    state,
  });

  res.json({ url: `${PCLOUD_AUTHORIZE_URL}?${params.toString()}` });
});

// 2. OAuth callback handler (with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const hostname =
    typeof req.query['hostname'] === 'string' ? req.query['hostname'] : undefined;
  const locationId =
    typeof req.query['locationid'] === 'string' ? req.query['locationid'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
    return;
  }

  const clientId = process.env['PCLOUD_CLIENT_ID'] || '';
  const clientSecret = process.env['PCLOUD_CLIENT_SECRET'] || '';
  const apiHost = resolvePCloudApiHost(hostname, locationId);

  try {
    const tokenUrl = new URL(`https://${apiHost}/oauth2_token`);
    tokenUrl.searchParams.set('client_id', clientId);
    tokenUrl.searchParams.set('client_secret', clientSecret);
    tokenUrl.searchParams.set('code', code);

    const tokenResp = await fetch(tokenUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const tokenData = (await tokenResp.json()) as {
      result?: number;
      access_token?: string;
      error?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token || (tokenData.result && tokenData.result !== 0)) {
      throw new Error(tokenData.error || 'Token exchange failed');
    }

    let email: string | undefined;
    let quota: number | undefined;
    let usedQuota: number | undefined;
    try {
      const userInfo = await pcloudApiJson<{
        result?: number;
        email?: string;
        quota?: number;
        usedquota?: number;
      }>(apiHost, 'userinfo', tokenData.access_token, {});
      if (userInfo.result === 0) {
        email = userInfo.email;
        quota = userInfo.quota;
        usedQuota = userInfo.usedquota;
      }
    } catch {
      // Non-fatal; proceed with connected session
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSession(sessionId, {
      accessToken: tokenData.access_token,
      apiHost,
      email,
      quota,
      usedQuota,
    });
    void bindSocialPCloudHost({
      accessToken: tokenData.access_token,
      apiHost,
      folderId: 0,
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('pCloud OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'pCloud token exchange failed'));
  }
});

// 3. Session & configuration status (never leaks tokens or secrets)
app.get('/api/auth/pcloud/status', (req, res) => {
  const configured = Boolean(
    process.env['PCLOUD_CLIENT_ID'] && process.env['PCLOUD_CLIENT_SECRET'],
  );
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) {
    res.json({
      configured,
      connected: false,
      callbackUrl: getRedirectUri('/auth/callback'),
    });
    return;
  }
  res.json({
    configured,
    connected: true,
    apiHost: session.apiHost,
    email: session.email || null,
    quota: session.quota ?? null,
    usedQuota: session.usedQuota ?? null,
    callbackUrl: getRedirectUri('/auth/callback'),
  });
});

// 4. Disconnect pCloud session (CSRF-protected by exact Origin match)
app.post('/api/auth/pcloud/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. Browse pCloud folders for selecting the music library root
app.get('/api/pcloud/folders', async (req, res) => {
  const session = requirePCloudSession(req, res);
  if (!session) return;

  try {
    const data = await pcloudApiJson<{
      result?: number;
      error?: string;
      metadata?: PCloudEntry;
    }>(session.apiHost, 'listfolder', session.accessToken, {
      folderid: '0',
      recursive: '1',
      nofiles: '1',
    });

    if (data.result && data.result !== 0) {
      res.status(400).json({ error: data.error || 'Could not list folders' });
      return;
    }

    const folders: PCloudFolderSummary[] = [
      { folderid: 0, name: 'All files (Root)', path: '/' },
    ];
    if (data.metadata) {
      collectFolders(data.metadata, '/', folders, 0);
    }
    res.json({ folders });
  } catch (err) {
    console.error('pCloud folders error:', err);
    res.status(500).json({ error: 'Failed to load pCloud folders.' });
  }
});

// 6. Sync audio files and optional looproom-library.json manifest from pCloud
app.get('/api/pcloud/sync', async (req, res) => {
  const session = requirePCloudSession(req, res);
  if (!session) return;

  const folderId = parseFolderId(req.query['folderid']);
  if (folderId === null) {
    res.status(400).json({ error: 'Invalid folder ID.' });
    return;
  }

  try {
    const data = await pcloudApiJson<{
      result?: number;
      error?: string;
      metadata?: PCloudEntry;
    }>(session.apiHost, 'listfolder', session.accessToken, {
      folderid: String(folderId),
      recursive: '1',
    });

    if (data.result && data.result !== 0) {
      res.status(400).json({ error: data.error || 'Could not sync pCloud folder.' });
      return;
    }

    const tracks: PCloudAudioItem[] = [];
    if (data.metadata) {
      const rootName =
        folderId === 0 || !data.metadata.name ? '/' : `/${data.metadata.name}`;
      collectAudioFiles(data.metadata, rootName, tracks);
    }

    let manifestFileId: number | null = null;
    if (data.metadata?.contents && Array.isArray(data.metadata.contents)) {
      const found = data.metadata.contents.find(
        (c) => !c.isfolder && c.name === MANIFEST_FILENAME && typeof c.fileid === 'number',
      );
      if (found && typeof found.fileid === 'number') {
        manifestFileId = found.fileid;
      }
    }

    let manifest: Record<string, unknown> | null = null;
    if (manifestFileId !== null) {
      try {
        const linkRes = await pcloudApiJson<{
          result?: number;
          hosts?: string[];
          path?: string;
        }>(session.apiHost, 'getfilelink', session.accessToken, {
          fileid: String(manifestFileId),
        });
        const host = linkRes.hosts?.[0];
        if (
          linkRes.result === 0 &&
          host &&
          linkRes.path &&
          isValidPCloudContentHost(host) &&
          linkRes.path.startsWith('/')
        ) {
          const manifestResp = await fetch(`https://${host}${linkRes.path}`);
          if (manifestResp.ok) {
            const text = await manifestResp.text();
            if (text.length <= MAX_MANIFEST_BYTES) {
              const parsed = JSON.parse(text) as unknown;
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                manifest = parsed as Record<string, unknown>;
              }
            }
          }
        }
      } catch {
        // Ignore corrupt/missing manifest and continue with audio files
      }
    }

    res.json({
      folderId,
      tracks,
      manifest,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('pCloud sync error:', err);
    res.status(500).json({ error: 'Failed to sync music library from pCloud.' });
  }
});

// 7. Save loop points & fade metadata manifest directly to pCloud
app.post('/api/pcloud/manifest', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const session = requirePCloudSession(req, res);
  if (!session) return;

  const folderId = parseFolderId(req.body?.folderId);
  const entries = req.body?.entries;
  if (folderId === null || !entries || typeof entries !== 'object' || Array.isArray(entries)) {
    res.status(400).json({ error: 'Invalid manifest payload.' });
    return;
  }

  const serialized = JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      entries,
    },
    null,
    2,
  );
  if (Buffer.byteLength(serialized, 'utf8') > MAX_MANIFEST_BYTES) {
    res.status(413).json({ error: 'Manifest exceeds maximum allowed size.' });
    return;
  }

  try {
    const form = new FormData();
    form.append(
      'file',
      new Blob([serialized], { type: 'application/json' }),
      MANIFEST_FILENAME,
    );

    const uploadUrl = new URL(`https://${session.apiHost}/uploadfile`);
    uploadUrl.searchParams.set('folderid', String(folderId));
    uploadUrl.searchParams.set('filename', MANIFEST_FILENAME);
    uploadUrl.searchParams.set('nopartial', '1');

    const uploadResp = await fetch(uploadUrl.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: form,
    });
    const uploadData = (await uploadResp.json()) as { result?: number; error?: string };
    if (!uploadResp.ok || (uploadData.result && uploadData.result !== 0)) {
      throw new Error(uploadData.error || 'Failed to upload manifest');
    }

    res.json({ ok: true, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('pCloud manifest save error:', err);
    res.status(500).json({ error: 'Failed to save loop metadata to pCloud.' });
  }
});

// 8. Stream audio file from pCloud via same-origin proxy (supports Range & Web Audio decoding)
app.get('/api/pcloud/stream/:fileid', async (req, res) => {
  const session = requirePCloudSession(req, res);
  if (!session) return;

  const fileId = parseFileId(req.params['fileid']);
  if (fileId === null) {
    res.status(400).json({ error: 'Invalid file ID.' });
    return;
  }

  try {
    const linkRes = await pcloudApiJson<{
      result?: number;
      error?: string;
      hosts?: string[];
      path?: string;
    }>(session.apiHost, 'getfilelink', session.accessToken, {
      fileid: String(fileId),
    });

    const host = linkRes.hosts?.[0];
    if (
      linkRes.result !== 0 ||
      !host ||
      !linkRes.path ||
      !isValidPCloudContentHost(host) ||
      !linkRes.path.startsWith('/')
    ) {
      res.status(404).json({ error: linkRes.error || 'Audio file link unavailable.' });
      return;
    }

    const upstreamHeaders: Record<string, string> = {};
    if (typeof req.headers.range === 'string') {
      upstreamHeaders['Range'] = req.headers.range;
    }

    const upstream = await fetch(`https://${host}${linkRes.path}`, {
      headers: upstreamHeaders,
    });

    if (!upstream.ok && upstream.status !== 206) {
      res.status(upstream.status).json({ error: 'Failed to fetch audio stream.' });
      return;
    }

    res.status(upstream.status);
    const forwardHeaders = [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
    ];
    for (const h of forwardHeaders) {
      const value = upstream.headers.get(h);
      if (value) res.setHeader(h, value);
    }
    res.setHeader('Cache-Control', 'private, max-age=300');

    if (upstream.body) {
      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    console.error('pCloud stream error:', err);
    res.status(500).json({ error: 'Audio stream error.' });
  }
});

registerCastRoutes(app);
registerSocialRoutes(app);

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
  const server = http.createServer(app);
  initCastWebSocketHub();
  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname === '/ws/cast') {
      handleCastUpgrade(req, socket, head);
    } else if (pathname === '/ws/social') {
      handleSocialUpgrade(req, socket, head);
    } else {
      socket.destroy();
    }
  });
  await initSocialPCloudFromEnv();
  server.listen(port, '0.0.0.0', () => {
    console.log(`Looproom server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
