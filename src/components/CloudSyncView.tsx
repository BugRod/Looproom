import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  FolderSync,
  LogOut,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { PCloudFolder, PCloudStatus, SyncedManifestEntry } from '../types';
import { formatBytes } from '../lib/format';

interface CloudSyncViewProps {
  pcloudStatus: PCloudStatus | null;
  pcloudFolders: PCloudFolder[];
  selectedFolderId: number;
  pcloudTrackCount: number;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  isSavingManifest: boolean;
  syncError: string | null;
  syncMessage: string | null;
  onRefreshStatus: () => Promise<void>;
  onSelectFolder: (folderId: number) => void;
  onSyncLibrary: () => Promise<void>;
  onPushManifest: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onExportJson: () => void;
  onImportJson: (entries: Record<string, SyncedManifestEntry>) => void;
}

export function CloudSyncView({
  pcloudStatus,
  pcloudFolders,
  selectedFolderId,
  pcloudTrackCount,
  lastSyncedAt,
  isSyncing,
  isSavingManifest,
  syncError,
  syncMessage,
  onRefreshStatus,
  onSelectFolder,
  onSyncLibrary,
  onPushManifest,
  onDisconnect,
  onExportJson,
  onImportJson,
}: CloudSyncViewProps) {
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(null);
        void onRefreshStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(
          typeof event.data.error === 'string'
            ? event.data.error
            : 'pCloud authentication failed.',
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onRefreshStatus]);

  const handleConnectPCloud = async () => {
    setAuthError(null);
    setConnecting(true);
    try {
      const resp = await fetch('/api/auth/pcloud/url', { credentials: 'include' });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setConnecting(false);
        setAuthError(data.error || 'pCloud OAuth is not configured yet.');
        return;
      }

      const popup = window.open(data.url, 'pcloud_oauth_popup', 'width=600,height=700');
      if (!popup) {
        setConnecting(false);
        setAuthError('Popups were blocked. Please allow popups for this site to connect pCloud.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        try {
          await onRefreshStatus();
        } catch {
          // Ignore transient close check error
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setAuthError(err instanceof Error ? err.message : 'Unable to start pCloud sign-in.');
    }
  };

  const displayCallbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : pcloudStatus?.callbackUrl || '';

  const handleCopyCallback = async () => {
    try {
      await navigator.clipboard.writeText(displayCallbackUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleImportFile = async (file: File) => {
    setImportFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as
        | { entries?: Record<string, SyncedManifestEntry> }
        | Record<string, SyncedManifestEntry>;
      const entries =
        parsed && typeof parsed === 'object' && 'entries' in parsed && parsed.entries
          ? (parsed.entries as Record<string, SyncedManifestEntry>)
          : (parsed as Record<string, SyncedManifestEntry>);
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
        throw new Error('Invalid format');
      }
      onImportJson(entries);
      setImportFeedback(`Imported ${Object.keys(entries).length} saved loop settings.`);
    } catch {
      setImportFeedback('Could not read loop settings JSON file.');
    }
  };

  const usedPct =
    pcloudStatus?.quota && pcloudStatus?.usedQuota
      ? Math.min(100, (pcloudStatus.usedQuota / pcloudStatus.quota) * 100)
      : 0;

  return (
    <section className="mx-auto w-full max-w-[1000px] px-4 py-5 md:px-8 md:py-8">
      <div className="mb-5 md:mb-8">
        <h1 className="text-xl font-semibold tracking-tight text-[#F4F3EF] md:text-3xl">
          Cloud Sync
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[#A1A5B0] md:mt-1.5 md:text-sm">
          Connect pCloud to stream your music library and sync saved loop points via{' '}
          <span className="font-mono-tabular text-[#F4F3EF]">looproom-library.json</span>.
        </p>
      </div>

      {/* Primary pCloud Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#16181D] p-5 md:rounded-xl md:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1E2128] border border-white/[0.08] md:h-12 md:w-12">
              <Cloud
                size={21}
                className={pcloudStatus?.connected ? 'text-[#3CB371]' : 'text-[#A1A5B0]'}
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#F4F3EF] md:text-lg">pCloud Storage</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#A1A5B0] md:text-sm">
                {pcloudStatus?.connected
                  ? `Connected${pcloudStatus.email ? ` as ${pcloudStatus.email}` : ''} · ${pcloudStatus.apiHost === 'eapi.pcloud.com' ? 'EU Region' : 'US Region'}`
                  : pcloudStatus?.configured
                    ? 'Ready to connect via OAuth 2.0'
                    : 'Waiting for pCloud OAuth credentials in Settings > Secrets'}
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {pcloudStatus?.connected ? (
              <button
                type="button"
                onClick={() => void onDisconnect()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#1E2128] px-4 py-2 text-sm font-medium text-[#A1A5B0] transition-colors hover:bg-[#272B34] hover:text-[#F4F3EF] whitespace-nowrap sm:min-h-[40px] sm:w-auto sm:rounded-lg"
              >
                <LogOut size={15} />
                <span>Disconnect</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnectPCloud()}
                disabled={connecting}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E8553A] px-5 py-2.5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#d6482f] disabled:opacity-60 whitespace-nowrap sm:min-h-[40px] sm:w-auto sm:rounded-lg"
              >
                <Cloud size={16} />
                <span>{connecting ? 'Connecting...' : 'Connect pCloud'}</span>
              </button>
            )}
          </div>
        </div>

        {(authError || syncError) && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-[#E8553A]/30 bg-[#E8553A]/10 px-4 py-3 text-xs text-[#F4F3EF] md:text-sm"
          >
            {authError || syncError}
          </p>
        )}

        {syncMessage && !syncError && (
          <p className="mt-4 rounded-xl border border-[#3CB371]/30 bg-[#3CB371]/10 px-4 py-3 text-xs text-[#F4F3EF] md:text-sm">
            {syncMessage}
          </p>
        )}

        {pcloudStatus?.connected ? (
          <div className="mt-6 space-y-5 border-t border-white/[0.08] pt-5 md:mt-7 md:space-y-6 md:pt-6">
            {typeof pcloudStatus.quota === 'number' && pcloudStatus.quota > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs text-[#A1A5B0]">
                  <span>Cloud storage used</span>
                  <span className="font-mono-tabular">
                    {formatBytes(pcloudStatus.usedQuota || 0)} / {formatBytes(pcloudStatus.quota)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-[#3CB371]"
                    style={{ width: `${usedPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-[1fr_auto_auto] md:items-end md:gap-4">
              <div>
                <label
                  htmlFor="pcloud-folder"
                  className="mb-1.5 block text-xs font-medium text-[#A1A5B0]"
                >
                  Music Library Folder
                </label>
                <select
                  id="pcloud-folder"
                  value={selectedFolderId}
                  onChange={(e) => onSelectFolder(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#121419] px-3 py-2 text-sm text-[#F4F3EF] focus:border-[#E8553A] focus:outline-none md:rounded-lg"
                >
                  {pcloudFolders.length === 0 ? (
                    <option value={0}>All files (Root)</option>
                  ) : (
                    pcloudFolders.map((folder) => (
                      <option key={folder.folderid} value={folder.folderid}>
                        {folder.path === '/' ? 'All files (Root)' : folder.path}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5 md:contents">
                <button
                  type="button"
                  onClick={() => void onSyncLibrary()}
                  disabled={isSyncing}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#E8553A] px-4 py-2.5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#d6482f] disabled:opacity-60 whitespace-nowrap md:rounded-lg"
                >
                  <RefreshCw size={15} className={isSyncing ? 'animate-spin' : ''} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Library'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void onPushManifest()}
                  disabled={isSavingManifest}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#1E2128] px-4 py-2.5 text-sm font-medium text-[#F4F3EF] transition-colors hover:bg-[#272B34] disabled:opacity-60 whitespace-nowrap md:rounded-lg"
                >
                  <FolderSync size={15} />
                  <span>{isSavingManifest ? 'Saving...' : 'Save Loops'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6F7480]">
              <span className="font-mono-tabular">{pcloudTrackCount} pCloud tracks loaded</span>
              <span aria-hidden="true">·</span>
              <span>
                {lastSyncedAt
                  ? `Synced ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Not synced yet'}
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-6 border-t border-white/[0.08] pt-5 md:mt-7 md:pt-6">
            <h3 className="text-sm font-medium text-[#F4F3EF]">pCloud Setup Details</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#A1A5B0]">
              Register an app in your pCloud developer dashboard, add the redirect URL below, and set{' '}
              <span className="font-mono-tabular text-[#F4F3EF]">PCLOUD_CLIENT_ID</span> and{' '}
              <span className="font-mono-tabular text-[#F4F3EF]">PCLOUD_CLIENT_SECRET</span> in AI Studio Settings &gt; Secrets.
            </p>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="font-mono-tabular min-w-0 flex-1 overflow-x-auto rounded-xl border border-white/[0.08] bg-[#121419] px-3 py-2.5 text-xs text-[#F4F3EF] whitespace-nowrap sm:rounded-lg">
                {displayCallbackUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCallback()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#1E2128] px-4 py-2 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#272B34] whitespace-nowrap shrink-0 sm:min-h-[38px] sm:rounded-lg"
              >
                {copiedUrl ? <Check size={14} className="text-[#3CB371]" /> : <Copy size={14} />}
                <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Portable Loop Metadata Backup */}
      <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#16181D] p-5 md:mt-6 md:rounded-xl md:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F4F3EF]">Portable Loop Backup</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#A1A5B0] md:text-sm">
              Export or import all your loop points, fade durations, and curve preferences as JSON.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:shrink-0">
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#1E2128] px-3.5 py-2 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#272B34] whitespace-nowrap sm:min-h-[38px] sm:rounded-lg"
            >
              <Download size={14} />
              <span>Export JSON</span>
            </button>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#1E2128] px-3.5 py-2 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#272B34] whitespace-nowrap sm:min-h-[38px] sm:rounded-lg">
              <Upload size={14} />
              <span>Import JSON</span>
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    void handleImportFile(f);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>
        </div>
        {importFeedback && (
          <p className="mt-3 text-xs text-[#3CB371]">{importFeedback}</p>
        )}
      </div>
    </section>
  );
}
