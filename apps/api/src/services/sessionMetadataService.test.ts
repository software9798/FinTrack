import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearGeolocationCacheForTesting,
  lookupApproximateIpLocation,
} from './ipGeolocationService';
import {
  assessLoginRiskIndicators,
  extractClientIp,
  formatDeviceLabel,
  formatRelativeActivity,
  isPrivateOrReservedIp,
  maskIpAddress,
  normalizeIpCandidate,
  parseDeviceMetadata,
} from './sessionMetadataService';

test('parseDeviceMetadata detects Windows 11 via Client Hints without fabricating hardware models', () => {
  const result = parseDeviceMetadata(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    {
      secChUa: '"Not(A:Brand";v="99", "Google Chrome";v="131", "Chromium";v="131"',
      secChUaMobile: '?0',
      secChUaPlatform: '"Windows"',
      secChUaPlatformVersion: '"15.0.0"',
    }
  );
  assert.equal(result.deviceType, 'desktop');
  assert.equal(result.osName, 'Windows');
  assert.equal(result.osVersion, '11');
  assert.equal(result.browserName, 'Chrome');
  assert.equal(result.deviceModel, null);
  assert.equal(formatDeviceLabel(result), 'Chrome 131 on Windows 11');
});

test('parseDeviceMetadata detects macOS, Android mobile, iOS iPhone, iPad tablet, and unknown UA cleanly', () => {
  const mac = parseDeviceMetadata(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
  );
  assert.equal(mac.deviceType, 'desktop');
  assert.equal(mac.osName, 'macOS');
  assert.equal(mac.browserName, 'Safari');
  assert.equal(mac.deviceModel, 'Macintosh');

  const android = parseDeviceMetadata(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.102 Mobile Safari/537.36'
  );
  assert.equal(android.deviceType, 'mobile');
  assert.equal(android.osName, 'Android');
  assert.equal(android.browserName, 'Mobile Chrome');

  const iphone = parseDeviceMetadata(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  );
  assert.equal(iphone.deviceType, 'mobile');
  assert.equal(iphone.osName, 'iOS');
  assert.equal(iphone.deviceVendor, 'Apple');
  assert.equal(iphone.deviceModel, 'iPhone');

  const ipad = parseDeviceMetadata(
    'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
  );
  assert.equal(ipad.deviceType, 'tablet');
  assert.equal(ipad.deviceModel, 'iPad');

  const unknown = parseDeviceMetadata('');
  assert.equal(unknown.deviceType, 'unknown');
  assert.equal(unknown.browserName, null);
  assert.equal(unknown.osName, null);
  assert.equal(formatDeviceLabel(unknown), 'Unknown device');
});

test('extractClientIp validates IPv4/IPv6, respects trustProxyHops, and blocks spoofed X-Forwarded-For', () => {
  // Spoofed leftmost X-Forwarded-For MUST be ignored with trustProxyHops=1
  const spoofed = extractClientIp(
    {
      headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.42' },
      socket: { remoteAddress: '10.0.0.5' },
    },
    { trustProxyHops: 1, isProduction: true }
  );
  assert.equal(spoofed.ipAddress, '203.0.113.42');
  assert.equal(spoofed.ipVersion, 4);
  assert.equal(spoofed.source, 'x-forwarded-for');

  // trustProxyHops=2 walks right-to-left skipping 1 upstream edge hop
  const twoHops = extractClientIp(
    {
      headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.77, 172.16.0.10' },
      socket: { remoteAddress: '10.0.0.5' },
    },
    { trustProxyHops: 2, isProduction: true }
  );
  assert.equal(twoHops.ipAddress, '198.51.100.77');

  // trustProxyHops=0 ignores forwarding headers completely
  const direct = extractClientIp(
    {
      headers: {
        'x-forwarded-for': '203.0.113.42',
        'cf-connecting-ip': '203.0.113.99',
      },
      socket: { remoteAddress: '::ffff:198.51.100.12' },
    },
    { trustProxyHops: 0, isProduction: true }
  );
  assert.equal(direct.ipAddress, '198.51.100.12');
  assert.equal(direct.source, 'socket');

  // Full IPv6 normalization
  const ipv6 = extractClientIp(
    {
      headers: { 'x-forwarded-for': '[2001:db8:85a3::8a2e:370:7334]:443' },
      socket: { remoteAddress: '10.0.0.1' },
    },
    { trustProxyHops: 1, isProduction: true }
  );
  assert.equal(ipv6.ipAddress, '2001:db8:85a3::8a2e:370:7334');
  assert.equal(ipv6.ipVersion, 6);

  // Never show 127.0.0.1 as a production user's public IP
  const loopbackProd = extractClientIp(
    { headers: {}, socket: { remoteAddress: '127.0.0.1' } },
    { trustProxyHops: 0, isProduction: true }
  );
  assert.equal(loopbackProd.ipAddress, null);
  assert.equal(loopbackProd.isLoopback, true);

  assert.equal(normalizeIpCandidate('not-an-ip'), null);
  assert.equal(isPrivateOrReservedIp('10.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.5'), true);
  assert.equal(isPrivateOrReservedIp('203.0.113.42'), false);
});

test('maskIpAddress and formatRelativeActivity produce safe human-readable output', () => {
  assert.equal(maskIpAddress('203.0.113.42'), '203.0.113.*');
  assert.equal(maskIpAddress('2001:db8:85a3::8a2e:370:7334'), '2001:db8:85a3::*');
  assert.equal(maskIpAddress(null), 'IP unavailable');
  assert.equal(maskIpAddress('127.0.0.1'), 'Localhost (loopback)');

  const now = new Date('2026-12-18T12:00:00.000Z');
  assert.equal(formatRelativeActivity(new Date('2026-12-18T11:59:10.000Z'), now), 'Active now');
  assert.equal(
    formatRelativeActivity(new Date('2026-12-18T11:45:00.000Z'), now),
    'Last active 15 minutes ago'
  );
  assert.equal(
    formatRelativeActivity(new Date('2026-12-18T09:00:00.000Z'), now),
    'Last active 3 hours ago'
  );
});

test('assessLoginRiskIndicators flags new device, browser/OS changes, and new IP/location honestly', () => {
  const baseline = [
    {
      deviceType: 'desktop',
      osName: 'Windows',
      browserName: 'Chrome',
      ipAddress: '203.0.113.10',
      approxLocation: 'Pune, Maharashtra, IN (approx.)',
    },
  ];

  const newPhone = assessLoginRiskIndicators(
    {
      deviceType: 'mobile',
      deviceVendor: 'Apple',
      deviceModel: 'iPhone',
      osName: 'iOS',
      osVersion: '18.0',
      browserName: 'Safari',
      browserVersion: '18.0',
      userAgent: 'Safari',
      ipAddress: '198.51.100.25',
      approxLocation: 'Delhi, DL, IN (approx.)',
    },
    baseline
  );
  assert.equal(newPhone.isNewDevice, true);
  assert.equal(newPhone.isUnrecognizedBrowserOrOs, true);
  assert.equal(newPhone.isNewLocationOrIpPrefix, true);
  assert.ok(newPhone.reasons.includes('new_device_type_or_os'));
});

test('lookupApproximateIpLocation skips private IPs, caches public lookups, and fails gracefully', async () => {
  clearGeolocationCacheForTesting();

  // Disabled by default
  const disabled = await lookupApproximateIpLocation('203.0.113.42', { provider: 'none' });
  assert.equal(disabled.approxLocation, null);
  assert.equal(disabled.source, 'none');

  // Private IP skipped without invoking fetch
  let fetchCalled = 0;
  const skipped = await lookupApproximateIpLocation('192.168.1.25', {
    provider: 'ipwho.is',
    fetchImpl: (async () => {
      fetchCalled += 1;
      throw new Error('Should not be called');
    }) as typeof fetch,
  });
  assert.equal(fetchCalled, 0);
  assert.equal(skipped.source, 'skipped');

  // Public IP lookup + cache hit
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({ success: true, city: 'Pune', region: 'Maharashtra', country_code: 'IN' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  const first = await lookupApproximateIpLocation('203.0.113.42', {
    provider: 'ipwho.is',
    fetchImpl: mockFetch,
  });
  assert.equal(first.approxLocation, 'Pune, Maharashtra, IN (approx.)');
  assert.equal(first.source, 'ipwho.is');

  const cached = await lookupApproximateIpLocation('203.0.113.42', {
    provider: 'ipwho.is',
    fetchImpl: (async () => {
      throw new Error('Should hit cache');
    }) as typeof fetch,
  });
  assert.equal(cached.source, 'cache');
  assert.equal(cached.approxLocation, 'Pune, Maharashtra, IN (approx.)');

  // Network error must never throw or block login
  clearGeolocationCacheForTesting();
  const failed = await lookupApproximateIpLocation('198.51.100.44', {
    provider: 'ipapi.co',
    fetchImpl: (async () => {
      throw new Error('Network down');
    }) as typeof fetch,
  });
  assert.equal(failed.approxLocation, null);
});
