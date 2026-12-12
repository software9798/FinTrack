/**
 * Resolves FinTrack API paths for both same-origin deployments (default `''`)
 * and split Vercel (frontend) + Render / Railway (Express API) deployments via `VITE_API_BASE_URL`.
 */
export function normalizeApiOrigin(raw?: string | null): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${pathname}`;
  } catch {
    return '';
  }
}

export function getApiOrigin(): string {
  return normalizeApiOrigin(import.meta.env?.VITE_API_BASE_URL as string | undefined);
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getApiOrigin()}${normalizedPath}`;
}
