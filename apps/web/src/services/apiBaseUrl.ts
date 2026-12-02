/**
 * Resolves FinTrack API paths for both same-origin deployments (default `''`)
 * and split Vercel (frontend) + Railway (Express API) deployments via `VITE_API_BASE_URL`.
 */
export function getApiOrigin(): string {
  const raw = (import.meta.env?.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
  if (!raw) return '';
  return raw.replace(/\/+$/, '');
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getApiOrigin()}${normalizedPath}`;
}
