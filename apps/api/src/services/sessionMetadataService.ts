import net from 'node:net';
import { UAParser } from 'ua-parser-js';

export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'unknown';

export interface ClientHintsInput {
  secChUa?: string | null;
  secChUaMobile?: string | null;
  secChUaPlatform?: string | null;
  secChUaPlatformVersion?: string | null;
  secChUaModel?: string | null;
}

export interface ParsedDeviceMetadata {
  deviceType: DeviceType;
  deviceVendor: string | null;
  deviceModel: string | null;
  osName: string | null;
  osVersion: string | null;
  browserName: string | null;
  browserVersion: string | null;
  userAgent: string | null;
}

export interface ClientIpResult {
  ipAddress: string | null;
  ipVersion: 4 | 6 | null;
  isLoopback: boolean;
  isPrivate: boolean;
  source: 'cf-connecting-ip' | 'x-forwarded-for' | 'express-ip' | 'socket' | 'unavailable';
}

const MAX_UA_LEN = 255;
const MAX_FIELD_LEN = 64;
const MAX_MODEL_LEN = 80;

function cleanHeaderValue(raw: string | null | undefined, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\r\n\t\0-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

function unquoteClientHint(raw: string | null | undefined, maxLen = MAX_FIELD_LEN): string | null {
  const cleaned = cleanHeaderValue(raw, maxLen + 4);
  if (!cleaned) return null;
  const unquoted = cleaned.replace(/^"+|"+$/g, '').trim();
  if (!unquoted || unquoted.toLowerCase() === 'unknown') return null;
  return unquoted.slice(0, maxLen);
}

/**
 * Safely extracts supported Chromium User-Agent Client Hints headers from an Express-style
 * header lookup function. Does NOT collect invasive fingerprints.
 */
export function extractClientHintsFromHeaders(
  getHeader: (name: string) => string | undefined
): ClientHintsInput {
  return {
    secChUa: getHeader('sec-ch-ua') ?? null,
    secChUaMobile: getHeader('sec-ch-ua-mobile') ?? null,
    secChUaPlatform: getHeader('sec-ch-ua-platform') ?? null,
    secChUaPlatformVersion: getHeader('sec-ch-ua-platform-version') ?? null,
    secChUaModel: getHeader('sec-ch-ua-model') ?? null,
  };
}

/**
 * Parses a Chromium `Sec-CH-UA` brand list string (skipping GREASE placeholder brands)
 * to extract a reliable browser name/version when available.
 */
function parseSecChUaBrand(
  raw: string | null | undefined
): { name: string; version: string | null } | null {
  const cleaned = cleanHeaderValue(raw, 255);
  if (!cleaned) return null;

  const brandRegex = /"([^"]+)"\s*;\s*v="([^"]*)"/g;
  const candidates: Array<{ name: string; version: string | null }> = [];
  let match: RegExpExecArray | null;
  while ((match = brandRegex.exec(cleaned)) !== null) {
    const brandName = match[1].trim();
    const version = match[2].trim() || null;
    if (!brandName) continue;
    // Skip GREASE brands like "Not(A:Brand", "Not_A Brand", "Not/A)Brand"
    if (/not.?a.?brand/i.test(brandName)) continue;
    candidates.push({ name: brandName, version });
  }

  if (candidates.length === 0) return null;

  // Prefer specific browsers over generic "Chromium"
  const preferred =
    candidates.find((c) => !/^chromium$/i.test(c.name)) ?? candidates[0];
  const normalizedName = preferred.name.replace(/^Google Chrome$/i, 'Chrome');
  return {
    name: normalizedName.slice(0, MAX_FIELD_LEN),
    version: preferred.version ? preferred.version.slice(0, 32) : null,
  };
}

/**
 * Normalizes a device type from UAParser + optional `Sec-CH-UA-Mobile` hint.
 * Never fabricates desktop laptop hardware models when unavailable.
 */
function normalizeDeviceType(
  rawType: string | undefined,
  secChUaMobile: string | null | undefined,
  osName: string | null
): DeviceType {
  if (rawType === 'tablet') return 'tablet';
  if (rawType === 'mobile') return 'mobile';
  if (rawType === 'desktop') return 'desktop';

  if (secChUaMobile?.trim() === '?1') {
    return 'mobile';
  }
  if (secChUaMobile?.trim() === '?0') {
    return 'desktop';
  }

  if (osName) {
    const lower = osName.toLowerCase();
    if (lower === 'ios' || lower === 'android') {
      return 'mobile';
    }
    if (
      lower.includes('windows') ||
      lower.includes('mac') ||
      lower.includes('linux') ||
      lower.includes('chrome os') ||
      lower.includes('ubuntu') ||
      lower.includes('fedora') ||
      lower.includes('debian')
    ) {
      return 'desktop';
    }
  }

  return 'unknown';
}

/**
 * Normalizes Windows 11 Client Hints platformVersion (major >= 13 indicates Windows 11).
 */
function refineWindowsVersion(
  osName: string | null,
  osVersion: string | null,
  hintPlatform: string | null,
  hintPlatformVersion: string | null
): { osName: string | null; osVersion: string | null } {
  const effectiveOs = osName ?? hintPlatform;
  if (!effectiveOs) return { osName: null, osVersion: null };

  if (/^windows$/i.test(effectiveOs) && hintPlatformVersion) {
    const major = Number(hintPlatformVersion.split('.')[0]);
    if (Number.isFinite(major)) {
      if (major >= 13) return { osName: 'Windows', osVersion: '11' };
      if (major >= 1) return { osName: 'Windows', osVersion: '10' };
    }
  }

  return {
    osName: effectiveOs.slice(0, MAX_FIELD_LEN),
    osVersion: (hintPlatformVersion && /^macos|windows|android$/i.test(effectiveOs)
      ? hintPlatformVersion
      : osVersion
    )
      ? (osVersion ?? hintPlatformVersion)!.slice(0, 32)
      : null,
  };
}

/**
 * Parses real device metadata on the server using `ua-parser-js` and supported
 * User-Agent Client Hints. Never fabricates laptop models or hardware identifiers.
 */
export function parseDeviceMetadata(
  rawUserAgent: string | null | undefined,
  clientHints: ClientHintsInput = {}
): ParsedDeviceMetadata {
  const sanitizedUa = cleanHeaderValue(rawUserAgent, MAX_UA_LEN);
  const parser = new UAParser(sanitizedUa ?? '');
  const parsed = parser.getResult();

  const hintPlatform = unquoteClientHint(clientHints.secChUaPlatform, MAX_FIELD_LEN);
  const hintPlatformVersion = unquoteClientHint(clientHints.secChUaPlatformVersion, 32);
  const hintModel = unquoteClientHint(clientHints.secChUaModel, MAX_MODEL_LEN);
  const hintBrand = parseSecChUaBrand(clientHints.secChUa);

  const rawBrowserName = cleanHeaderValue(parsed.browser.name, MAX_FIELD_LEN);
  const rawBrowserVersion = cleanHeaderValue(parsed.browser.version, 32);
  const browserName = rawBrowserName ?? hintBrand?.name ?? null;
  const browserVersion = rawBrowserVersion ?? hintBrand?.version ?? null;

  const rawOsName = cleanHeaderValue(parsed.os.name, MAX_FIELD_LEN);
  const rawOsVersion = cleanHeaderValue(parsed.os.version, 32);
  const refinedOs = refineWindowsVersion(rawOsName, rawOsVersion, hintPlatform, hintPlatformVersion);

  const deviceType = normalizeDeviceType(
    parsed.device.type,
    clientHints.secChUaMobile,
    refinedOs.osName
  );

  // Only populate vendor/model when genuinely present in UA or Client Hints
  // (e.g., Android/iOS mobile devices — never invent "MacBook Pro" or "Dell XPS").
  const rawVendor = cleanHeaderValue(parsed.device.vendor, MAX_FIELD_LEN);
  const rawModel = cleanHeaderValue(parsed.device.model, MAX_MODEL_LEN) ?? hintModel;

  // Guard against generic UA placeholder model strings
  const cleanModel =
    rawModel && !/^(unknown|generic|desktop|mobile|tablet|pc|k)$/i.test(rawModel)
      ? rawModel
      : null;

  return {
    deviceType,
    deviceVendor: rawVendor,
    deviceModel: cleanModel,
    osName: refinedOs.osName,
    osVersion: refinedOs.osVersion,
    browserName,
    browserVersion,
    userAgent: sanitizedUa,
  };
}

/**
 * Strips brackets/ports and normalizes IPv4-mapped IPv6 (`::ffff:x.x.x.x`) addresses.
 * Returns null if the value is not a valid IPv4 or IPv6 literal.
 */
export function normalizeIpCandidate(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  // Strip surrounding quotes or IPv6 brackets with optional port: [2001:db8::1]:443
  candidate = candidate.replace(/^"+|"+$/g, '').trim();
  const bracketMatch = candidate.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketMatch) {
    candidate = bracketMatch[1];
  } else if (net.isIP(candidate) === 0 && /^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // Strip IPv4 :port suffix
    candidate = candidate.replace(/:\d+$/, '');
  }

  // Normalize IPv4-mapped IPv6
  const mappedMatch = candidate.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mappedMatch) {
    candidate = mappedMatch[1];
  }

  // Strip IPv6 zone ID (e.g. fe80::1%eth0)
  const zoneIdx = candidate.indexOf('%');
  if (zoneIdx > 0) {
    candidate = candidate.slice(0, zoneIdx);
  }

  const version = net.isIP(candidate);
  if (version === 0) return null;
  return candidate.toLowerCase();
}

export function isLoopbackIp(ip: string | null | undefined): boolean {
  const normalized = normalizeIpCandidate(ip);
  if (!normalized) return false;
  if (normalized === '::1') return true;
  if (net.isIPv4(normalized)) {
    return normalized.startsWith('127.');
  }
  return false;
}

export function isPrivateOrReservedIp(ip: string | null | undefined): boolean {
  const normalized = normalizeIpCandidate(ip);
  if (!normalized) return true;
  if (isLoopbackIp(normalized)) return true;

  if (net.isIPv4(normalized)) {
    const [a, b] = normalized.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  // IPv6 private / link-local / unique-local / unspecified
  if (normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true; // link-local fe80::/10
  }
  if (normalized.startsWith('ff')) return true; // multicast
  return false;
}

export interface ExtractClientIpRequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string | undefined };
}

export interface ExtractClientIpOptions {
  /** Number of verified reverse proxy hops in front of Express (0 = direct, 1 = Render default). */
  trustProxyHops?: number;
  /** When true, loopback addresses (127.0.0.1 / ::1) are suppressed to null instead of displayed as public user IPs. */
  isProduction?: boolean;
}

function parseHeaderList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const rawList = Array.isArray(value) ? value : [value];
  return rawList
    .flatMap((entry) => entry.split(','))
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Extracts the real client IP safely across Render / Vercel / Cloudflare proxies
 * while resisting spoofed leftmost `X-Forwarded-For` headers.
 *
 * Strategy:
 * - When `trustProxyHops === 0`, ignore forwarding headers completely and use only the direct socket peer.
 * - When `trustProxyHops >= 1` and the direct socket peer is trusted/proxied:
 *   - Prefer valid `CF-Connecting-IP` only when present and valid (Cloudflare/Render edge sets this cleanly).
 *   - Otherwise walk the combined forwarding chain `[...X-Forwarded-For, socketRemoteAddr]`
 *     from RIGHT to LEFT, skipping at most `trustProxyHops` proxy hops, so an attacker-injected
 *     leftmost `X-Forwarded-For` value cannot spoof the recorded IP.
 * - Never fabricates `127.0.0.1` when undetermined; returns `ipAddress: null` in production if
 *   only loopback or unparseable values exist.
 */
export function extractClientIp(
  req: ExtractClientIpRequestLike,
  options: ExtractClientIpOptions = {}
): ClientIpResult {
  const trustProxyHops =
    typeof options.trustProxyHops === 'number' && Number.isFinite(options.trustProxyHops)
      ? Math.max(0, Math.min(5, Math.floor(options.trustProxyHops)))
      : 1;
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';

  const makeResult = (
    raw: string | null,
    source: ClientIpResult['source']
  ): ClientIpResult => {
    const normalized = normalizeIpCandidate(raw);
    if (!normalized) {
      return {
        ipAddress: null,
        ipVersion: null,
        isLoopback: false,
        isPrivate: false,
        source: 'unavailable',
      };
    }

    const loopback = isLoopbackIp(normalized);
    if (isProduction && loopback) {
      // Never show 127.0.0.1 as a production user's public IP address.
      return {
        ipAddress: null,
        ipVersion: null,
        isLoopback: true,
        isPrivate: true,
        source: 'unavailable',
      };
    }

    const version = net.isIP(normalized) === 6 ? 6 : 4;
    return {
      ipAddress: normalized,
      ipVersion: version,
      isLoopback: loopback,
      isPrivate: isPrivateOrReservedIp(normalized),
      source,
    };
  };

  if (trustProxyHops === 0) {
    return makeResult(req.socket?.remoteAddress ?? req.ip ?? null, 'socket');
  }

  // Only inspect forwarding headers when trustProxyHops >= 1
  const cfConnectingRaw = req.headers['cf-connecting-ip'];
  const cfCandidate = Array.isArray(cfConnectingRaw) ? cfConnectingRaw[0] : cfConnectingRaw;
  const cfIp = normalizeIpCandidate(cfCandidate);
  if (cfIp) {
    return makeResult(cfIp, 'cf-connecting-ip');
  }

  const forwardedParts = parseHeaderList(req.headers['x-forwarded-for'])
    .map(normalizeIpCandidate)
    .filter((v): v is string => v !== null);

  if (forwardedParts.length > 0) {
    // Walk from RIGHT to LEFT skipping up to (trustProxyHops - 1) additional proxies
    // (the outermost proxy appended the client IP immediately to its left).
    // e.g. trustProxyHops = 1 & XFF = [spoofed, realClient] -> index = length - 1 => realClient
    // e.g. trustProxyHops = 2 & XFF = [spoofed, realClient, edgeProxy] -> index = length - 2 => realClient
    const idx = Math.max(0, forwardedParts.length - trustProxyHops);
    const chosen = forwardedParts[idx];
    return makeResult(chosen, 'x-forwarded-for');
  }

  const expressIp = normalizeIpCandidate(req.ip);
  if (expressIp) {
    return makeResult(expressIp, 'express-ip');
  }

  return makeResult(req.socket?.remoteAddress ?? null, 'socket');
}

/**
 * Masks an IPv4 or IPv6 address for privacy-safe UI display (e.g. `203.0.113.*`,
 * `2001:db8:85a3::*`). Returns `'IP unavailable'` when null or invalid.
 */
export function maskIpAddress(ip: string | null | undefined): string {
  const normalized = normalizeIpCandidate(ip);
  if (!normalized) return 'IP unavailable';
  if (isLoopbackIp(normalized)) return 'Localhost (loopback)';

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
  }

  // IPv6: expose first 3 hextets / prefix only
  const expanded = normalized.split(':').filter(Boolean);
  const prefix = expanded.slice(0, 3).join(':');
  return `${prefix || '::'}::*`;
}

/**
 * Builds a human-readable, truthful device display label without fabricating hardware names.
 */
export function formatDeviceLabel(meta: {
  deviceName?: string | null;
  browserName?: string | null;
  browserVersion?: string | null;
  osName?: string | null;
  osVersion?: string | null;
  deviceVendor?: string | null;
  deviceModel?: string | null;
  deviceType?: string | null;
}): string {
  if (meta.deviceName?.trim()) {
    return meta.deviceName.trim();
  }

  const majorBrowserVer = meta.browserVersion?.split('.')[0];
  const browserPart = meta.browserName
    ? `${meta.browserName}${majorBrowserVer ? ` ${majorBrowserVer}` : ''}`
    : null;

  const osPart = meta.osName
    ? `${meta.osName}${meta.osVersion ? ` ${meta.osVersion}` : ''}`
    : null;

  if (browserPart && osPart) {
    return `${browserPart} on ${osPart}`;
  }
  if (browserPart) {
    return browserPart;
  }
  if (meta.deviceVendor && meta.deviceModel) {
    return `${meta.deviceVendor} ${meta.deviceModel}`;
  }
  if (osPart) {
    return osPart;
  }
  if (meta.deviceType && meta.deviceType !== 'unknown') {
    const cap = meta.deviceType.charAt(0).toUpperCase() + meta.deviceType.slice(1);
    return `${cap} browser session`;
  }
  return 'Unknown device';
}

/**
 * Formats a session's lastActiveAt timestamp into clear relative status copy.
 */
export function formatRelativeActivity(
  lastActiveAt: Date | string,
  now: Date = new Date()
): string {
  const ts = lastActiveAt instanceof Date ? lastActiveAt.getTime() : Date.parse(lastActiveAt);
  if (Number.isNaN(ts)) return 'Activity unavailable';

  const diffMs = Math.max(0, now.getTime() - ts);
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 120) return 'Active now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `Last active ${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  }

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `Last active ${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `Last active ${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
  }

  return new Date(ts).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

/**
 * Evaluates whether an incoming login exhibits new-device or unrecognized browser/OS
 * risk indicators compared against previously seen sessions for the same user.
 * Never claims definitive compromise — outputs risk indicator flags only.
 */
export function assessLoginRiskIndicators(
  incoming: ParsedDeviceMetadata & { ipAddress: string | null; approxLocation?: string | null },
  previousSessions: Array<{
    deviceType: string;
    osName: string | null;
    browserName: string | null;
    ipAddress: string | null;
    approxLocation?: string | null;
  }>
): {
  isNewDevice: boolean;
  isUnrecognizedBrowserOrOs: boolean;
  isNewLocationOrIpPrefix: boolean;
  reasons: string[];
} {
  if (previousSessions.length === 0) {
    return {
      isNewDevice: false,
      isUnrecognizedBrowserOrOs: false,
      isNewLocationOrIpPrefix: false,
      reasons: [],
    };
  }

  const sameDeviceClass = previousSessions.some(
    (s) =>
      s.deviceType === incoming.deviceType &&
      (s.osName ?? '').toLowerCase() === (incoming.osName ?? '').toLowerCase()
  );

  const sameBrowserAndOs = previousSessions.some(
    (s) =>
      (s.browserName ?? '').toLowerCase() === (incoming.browserName ?? '').toLowerCase() &&
      (s.osName ?? '').toLowerCase() === (incoming.osName ?? '').toLowerCase()
  );

  const incomingMasked = incoming.ipAddress ? maskIpAddress(incoming.ipAddress) : null;
  const knownMaskedIps = new Set(
    previousSessions
      .map((s) => (s.ipAddress ? maskIpAddress(s.ipAddress) : null))
      .filter((v): v is string => v !== null && v !== 'IP unavailable')
  );

  const knownLocations = new Set(
    previousSessions
      .map((s) => s.approxLocation?.trim().toLowerCase() || null)
      .filter((v): v is string => v !== null)
  );

  const isNewDevice = !sameDeviceClass;
  const isUnrecognizedBrowserOrOs = !sameBrowserAndOs;

  const ipPrefixChanged =
    Boolean(incomingMasked && incomingMasked !== 'IP unavailable') &&
    knownMaskedIps.size > 0 &&
    !knownMaskedIps.has(incomingMasked!);

  const locationChanged =
    Boolean(incoming.approxLocation?.trim()) &&
    knownLocations.size > 0 &&
    !knownLocations.has(incoming.approxLocation!.trim().toLowerCase());

  const isNewLocationOrIpPrefix = ipPrefixChanged || locationChanged;

  const reasons: string[] = [];
  if (isNewDevice) reasons.push('new_device_type_or_os');
  else if (isUnrecognizedBrowserOrOs) reasons.push('unrecognized_browser_or_os');
  if (locationChanged) reasons.push('new_approximate_location');
  else if (ipPrefixChanged) reasons.push('new_ip_network');

  return {
    isNewDevice,
    isUnrecognizedBrowserOrOs,
    isNewLocationOrIpPrefix,
    reasons,
  };
}
