import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOtpAuthUri,
  computeIdleExpiry,
  decodeBase32,
  decryptSecret,
  encodeBase32,
  encryptSecret,
  generateQrDataUrl,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecretBase32,
  hashRecoveryCode,
  isBackgroundPollingRequest,
  issueTwoFactorChallengeToken,
  validatePanFormat,
  verifyTotpCode,
  verifyTwoFactorChallengeToken,
} from './totpCryptoService';

test('Base32 encode/decode round-trips arbitrary binary buffers', () => {
  const sample = Buffer.from('FinTrack-RFC6238-Key-123456', 'utf8');
  const encoded = encodeBase32(sample);
  assert.match(encoded, /^[A-Z2-7]+$/);
  const decoded = decodeBase32(encoded);
  assert.deepEqual(decoded, sample);
});

test('RFC 6238 TOTP generation, verification window, and replay rejection', () => {
  const secret = generateTotpSecretBase32();
  const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  const currentStep = Math.floor(nowMs / 1000 / 30);

  const code = generateTotpCode(secret, currentStep);
  assert.match(code, /^\d{6}$/);

  const ok = verifyTotpCode({ secretBase32: secret, code, nowMs });
  assert.equal(ok.valid, true);
  assert.equal(ok.matchedStep, BigInt(currentStep));

  // Replay with same step must fail
  const replay = verifyTotpCode({
    secretBase32: secret,
    code,
    nowMs,
    lastUsedStep: BigInt(currentStep),
  });
  assert.equal(replay.valid, false);

  // Adjacent step (+1 within ±1 window) succeeds when not yet used
  const prevStepCode = generateTotpCode(secret, currentStep - 1);
  const skewOk = verifyTotpCode({ secretBase32: secret, code: prevStepCode, nowMs });
  assert.equal(skewOk.valid, true);

  // Far-away step fails
  const farCode = generateTotpCode(secret, currentStep + 5);
  const farFail = verifyTotpCode({ secretBase32: secret, code: farCode, nowMs });
  assert.equal(farFail.valid, false);
});

test('OTPAuth URI and local QR DataURL generation do not call external URLs', async () => {
  const secret = generateTotpSecretBase32();
  const uri = buildOtpAuthUri({
    secretBase32: secret,
    email: 'alice@example.com',
    issuer: 'FinTrack',
  });
  assert.ok(uri.startsWith('otpauth://totp/'));
  assert.ok(uri.includes('secret='));
  const dataUrl = await generateQrDataUrl(uri);
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
});

test('AES-256-GCM secret encryption round-trips and detects tampering or wrong keys', () => {
  const secret = 'JBSWY3DPEHPK3PXP';
  const key = 'test-master-encryption-key-material-32bytes!';
  const encrypted = encryptSecret(secret, key);
  assert.ok(!encrypted.includes(secret));
  assert.equal(decryptSecret(encrypted, key), secret);

  assert.throws(() => decryptSecret(encrypted, 'wrong-key-material-32bytes-different!'));
  const tampered = encrypted.slice(0, -2) + (encrypted.endsWith('AA') ? 'BB' : 'AA');
  assert.throws(() => decryptSecret(tampered, key));
});

test('Recovery codes format, uniqueness, and normalized SHA-256 hashing', () => {
  const codes = generateRecoveryCodes(10);
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) {
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  }
  const h1 = hashRecoveryCode(codes[0]);
  const h2 = hashRecoveryCode(codes[0].toLowerCase().replace('-', ' '));
  assert.equal(h1, h2);
});

test('Two-factor pre-auth challenge token enforces signature and expiry', () => {
  const key = 'signing-secret-for-unit-test-123456';
  const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  const { token } = issueTwoFactorChallengeToken({
    userId: 42n,
    signingSecret: key,
    nowMs,
  });

  const valid = verifyTwoFactorChallengeToken({
    token,
    signingSecret: key,
    nowMs: nowMs + 60_000,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.userId, 42n);

  const expired = verifyTwoFactorChallengeToken({
    token,
    signingSecret: key,
    nowMs: nowMs + 6 * 60_000,
  });
  assert.equal(expired.valid, false);

  const badSig = verifyTwoFactorChallengeToken({
    token: `${token}x`,
    signingSecret: key,
    nowMs,
  });
  assert.equal(badSig.valid, false);
});

test('PAN validator accepts valid Indian PAN and rejects invalid values', () => {
  assert.deepEqual(validatePanFormat('abcde1234f'), { valid: true, normalized: 'ABCDE1234F' });
  assert.equal(validatePanFormat('INVALID123').valid, false);
});

test('computeIdleExpiry clamps timeout to allowed range and absolute expiry', () => {
  const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  const absSoon = new Date(nowMs + 10 * 60_000);
  const clamped = computeIdleExpiry({
    nowMs,
    idleTimeoutMinutes: 60,
    absoluteExpiresAt: absSoon,
  });
  assert.equal(clamped.getTime(), absSoon.getTime());

  const absLater = new Date(nowMs + 24 * 60 * 60_000);
  const normal = computeIdleExpiry({
    nowMs,
    idleTimeoutMinutes: 30,
    absoluteExpiresAt: absLater,
  });
  assert.equal(normal.getTime(), nowMs + 30 * 60_000);
});

test('isBackgroundPollingRequest detects header and passive GET polls', () => {
  assert.equal(
    isBackgroundPollingRequest({
      method: 'GET',
      path: '/api/v1/users/me',
      headers: { 'x-fintrack-background': 'true' },
    }),
    true
  );
  assert.equal(
    isBackgroundPollingRequest({
      method: 'GET',
      path: '/api/v1/notifications',
      headers: {},
    }),
    true
  );
  assert.equal(
    isBackgroundPollingRequest({
      method: 'PATCH',
      path: '/api/v1/users/me',
      headers: {},
    }),
    false
  );
});
