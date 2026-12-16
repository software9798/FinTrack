import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import {
  DocumentRequestError,
  fetchSignedDocumentBlob,
  requestSignedDocumentLink,
  type WorkspaceDocumentHeaders,
} from '../../services/documentApiClient';

interface PrivateDocumentPreviewProps {
  documentId: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  initialSignedUrl: string;
  workspaceHeaders: WorkspaceDocumentHeaders;
  heightClassName?: string;
  onDownload?: () => void;
  onSignedUrlRefreshed?: (url: string, expiresAt: string) => void;
}

/**
 * Renders private PDF and image documents reliably across cross-origin deployments
 * (e.g. Vercel frontend + Render API + Supabase private storage) by fetching the
 * short-lived signed document into a same-origin Blob URL.
 * - Automatically refreshes expired (403) signed links once
 * - Revokes object URLs cleanly on unmount/update
 * - Surfaces clear error & fallback controls instead of a silent blank iframe
 */
export function PrivateDocumentPreview({
  documentId,
  fileName,
  mimeType,
  initialSignedUrl,
  workspaceHeaders,
  heightClassName = 'h-[460px]',
  onDownload,
  onSignedUrlRefreshed,
}: PrivateDocumentPreviewProps) {
  const isPdf = mimeType === 'application/pdf';
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const activeObjectUrlRef = useRef<string | null>(null);
  const initialSignedUrlRef = useRef(initialSignedUrl);
  const workspaceHeadersRef = useRef(workspaceHeaders);
  const onSignedUrlRefreshedRef = useRef(onSignedUrlRefreshed);

  initialSignedUrlRef.current = initialSignedUrl;
  workspaceHeadersRef.current = workspaceHeaders;
  onSignedUrlRefreshedRef.current = onSignedUrlRefreshed;

  const revokeCurrentBlob = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadPreview() {
      setLoading(true);
      setErrorMessage(null);
      revokeCurrentBlob();
      setBlobUrl(null);

      let targetUrl = initialSignedUrlRef.current;
      const forceFreshLink = reloadNonce > 0 || !targetUrl;

      try {
        if (forceFreshLink) {
          const refreshed = await requestSignedDocumentLink(
            workspaceHeadersRef.current,
            documentId,
            'inline'
          );
          if (cancelled) return;
          targetUrl = refreshed.url;
          onSignedUrlRefreshedRef.current?.(refreshed.url, refreshed.expiresAt);
        }

        let blob: Blob;
        try {
          blob = await fetchSignedDocumentBlob(targetUrl, mimeType, controller.signal);
        } catch (err) {
          // If the signed link expired (403) before opening the preview, refresh once automatically
          if (
            !cancelled &&
            !forceFreshLink &&
            err instanceof DocumentRequestError &&
            err.status === 403
          ) {
            const refreshed = await requestSignedDocumentLink(
              workspaceHeadersRef.current,
              documentId,
              'inline'
            );
            if (cancelled) return;
            onSignedUrlRefreshedRef.current?.(refreshed.url, refreshed.expiresAt);
            blob = await fetchSignedDocumentBlob(refreshed.url, mimeType, controller.signal);
          } else {
            throw err;
          }
        }

        if (cancelled) return;
        const nextUrl = URL.createObjectURL(blob);
        activeObjectUrlRef.current = nextUrl;
        setBlobUrl(nextUrl);
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Unable to load the private document preview. Try refreshing or downloading.'
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadPreview();

    return () => {
      cancelled = true;
      controller.abort();
      revokeCurrentBlob();
    };
  }, [documentId, mimeType, reloadNonce, revokeCurrentBlob]);

  if (loading) {
    return (
      <div
        className={`flex ${heightClassName} w-full flex-col items-center justify-center gap-2.5 p-6 text-center text-xs text-slate-500 dark:text-slate-400`}
      >
        <Loader2 className="h-6 w-6 animate-spin text-violet-500 dark:text-cyan-400" />
        <p className="font-medium text-slate-700 dark:text-slate-200">
          Loading private {isPdf ? 'PDF' : 'receipt'} preview...
        </p>
        <p className="text-[11px] opacity-80">Streaming via short-lived access-controlled link</p>
      </div>
    );
  }

  if (errorMessage || !blobUrl) {
    return (
      <div
        className={`flex ${heightClassName} w-full flex-col items-center justify-center gap-3 p-6 text-center`}
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400">
          <AlertCircle className="h-5 w-5" />
        </div>
        <div className="max-w-xs space-y-1">
          <p className="text-xs font-semibold text-slate-900 dark:text-white">
            Private preview unavailable
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {errorMessage || 'Unable to render this document inline.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry Preview
          </button>
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Download {isPdf ? 'PDF' : 'File'}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (isPdf) {
    return (
      <div className="flex w-full flex-col">
        <iframe
          src={blobUrl}
          title={`Preview of ${fileName}`}
          className={`${heightClassName} w-full border-0 bg-white`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
          <span>Rendered securely from private vault</span>
          <div className="flex items-center gap-2.5">
            <a
              href={blobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-violet-600 hover:underline dark:text-cyan-400"
            >
              <ExternalLink className="h-3 w-3" />
              Open PDF
            </a>
            <a
              href={blobUrl}
              download={fileName}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            >
              <Download className="h-3 w-3" />
              Download
            </a>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <img
      src={blobUrl}
      alt={`Uploaded receipt ${fileName}`}
      className="max-h-[480px] w-full object-contain"
    />
  );
}
