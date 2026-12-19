import { isPrivateOrReservedIp, normalizeIpCandidate } from './sessionMetadataService';

export type IpGeolocationProvider = 'none' | 'ipwho.is' | 'ipapi.co';

export interface IpGeolocationResult {
  approxLocation: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  source: IpGeolocationProvider | 'cache' | 'skipped';
}

interface CacheEntry {
  result: IpGeolocationResult;
  expiresAt: number;
}

const DEFAULT_TIMEOUT_MS = 1800;
const DEFAULT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_ENTRIES = 1000;

const locationCache = new Map<string, CacheEntry>();
let rateLimitedUntil = 0;

export function clearGeolocationCacheForTesting(): void {
  locationCache.clear();
  rateLimitedUntil = 0;
}

function resolveProvider(override?: string): IpGeolocationProvider {
  const raw = (override ?? process.env.IP_GEOLOCATION_PROVIDER ?? 'none').trim().toLowerCase();
  if (raw === 'ipwho.is' || raw === 'ipwhois') return 'ipwho.is';
  if (raw === 'ipapi.co' || raw === 'ipapi') return 'ipapi.co';
  return 'none';
}

function resolveTimeoutMs(override?: number): number {
  const raw = override ?? Number(process.env.IP_GEOLOCATION_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(raw)) return DEFAULT_TIMEOUT_MS;
  return Math.max(400, Math.min(4000, Math.round(raw)));
}

function cleanPart(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\r\n\t\0-\x1f\x7f]+/g, ' ').trim();
  if (!cleaned || cleaned.length > 64) return null;
  return cleaned;
}

function formatApproxLocation(
  city: string | null,
  region: string | null,
  country: string | null
): string | null {
  const parts = [city, region, country].filter((p): p is string => Boolean(p));
  if (parts.length === 0) return null;
  return `${parts.join(', ')} (approx.)`.slice(0, 160);
}

function setCached(ip: string, result: IpGeolocationResult): void {
  if (locationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = locationCache.keys().next().value;
    if (oldestKey) locationCache.delete(oldestKey);
  }
  locationCache.set(ip, {
    result,
    expiresAt: Date.now() + DEFAULT_CACHE_TTL_MS,
  });
}

export interface LookupIpGeolocationOptions {
  provider?: IpGeolocationProvider;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Optional, non-blocking server-side approximate IP geolocation lookup.
 *
 * Privacy & reliability guarantees:
 * - Opt-in via `IP_GEOLOCATION_PROVIDER` (`ipwho.is` or `ipapi.co`); disabled (`none`) by default.
 * - Never sends loopback, private, link-local, or invalid IPs to external services.
 * - Never requests browser GPS permissions or stores precise coordinates.
 * - Clearly labels results as approximate IP-based locations (`(approx.)`).
 * - Bounded timeout (default 1.8s), in-memory TTL cache, and rate-limit cooldown so
 *   provider failures, VPNs, proxies, or outages NEVER block or fail user authentication.
 */
export async function lookupApproximateIpLocation(
  rawIp: string | null | undefined,
  options: LookupIpGeolocationOptions = {}
): Promise<IpGeolocationResult> {
  const empty = (source: IpGeolocationResult['source']): IpGeolocationResult => ({
    approxLocation: null,
    city: null,
    region: null,
    country: null,
    source,
  });

  const provider = resolveProvider(options.provider);
  if (provider === 'none') {
    return empty('none');
  }

  const normalizedIp = normalizeIpCandidate(rawIp);
  if (!normalizedIp || isPrivateOrReservedIp(normalizedIp)) {
    return empty('skipped');
  }

  const cached = locationCache.get(normalizedIp);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.result, source: 'cache' };
  }

  if (Date.now() < rateLimitedUntil) {
    return empty('skipped');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const endpoint =
      provider === 'ipwho.is'
        ? `https://ipwho.is/${encodeURIComponent(normalizedIp)}`
        : `https://ipapi.co/${encodeURIComponent(normalizedIp)}/json/`;

    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (response.status === 429) {
      rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
      return empty(provider);
    }

    if (!response.ok) {
      return empty(provider);
    }

    const payload = (await response.json()) as Record<string, unknown>;
    if (provider === 'ipwho.is' && payload.success === false) {
      return empty(provider);
    }
    if (provider === 'ipapi.co' && payload.error === true) {
      return empty(provider);
    }

    const city = cleanPart(payload.city);
    const region = cleanPart(payload.region ?? payload.region_name);
    const country = cleanPart(payload.country_code ?? payload.country);
    const approxLocation = formatApproxLocation(city, region, country);

    const result: IpGeolocationResult = {
      approxLocation,
      city,
      region,
      country,
      source: provider,
    };

    if (approxLocation) {
      setCached(normalizedIp, result);
    }
    return result;
  } catch {
    // Failures, timeouts, DNS errors, or VPN blocks must NEVER interrupt login.
    return empty(provider);
  } finally {
    clearTimeout(timer);
  }
}
