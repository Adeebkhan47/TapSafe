import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isPrivateOrReservedIP,
  validateAndNormalizeUrl,
  extractUrlsFromText,
  redactSensitiveUrl
} from '../../backend/middleware/urlValidation.js';
import {
  analyzeTapSafeSubmission,
  TAPSAFE_VERDICTS
} from '../../backend/services/tapsafeAnalyzer.js';
import { evaluateWorkerEgress } from '../../backend/services/sandboxWorker.js';
import { createSandboxSession } from '../../backend/services/sandboxManager.js';
import { listLabFixtures, getLabFixture } from '../../backend/services/syntheticLabFixtures.js';

test('SSRF IP Validation: blocks IPv4, IPv6, hex-mapped IPv4, multicast, and zone IDs', () => {
  const blocked = [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.5.4',
    '192.168.1.10',
    '100.64.0.1',
    '169.254.169.254',
    '224.0.0.1',
    '0.0.0.0',
    '::1',
    'fe80::1%eth0',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '64:ff9b::7f00:1'
  ];

  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIP(ip), true, `Expected ${ip} to be blocked`);
  }

  assert.equal(isPrivateOrReservedIP('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIP('2606:4700:4700::1111'), false);
});

test('URL Validation: rejects javascript:, file:, data:, intent: schemes before normalization', () => {
  const dangerous = [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'intent://scan/#Intent;scheme=http;end'
  ];
  for (const u of dangerous) {
    const res = validateAndNormalizeUrl(u);
    assert.equal(res.valid, false, `Expected ${u} to be rejected`);
    assert.ok(res.rejectedScheme, `Expected rejectedScheme for ${u}`);
  }
});

test('Intake & Redaction: extracts URLs from text and redacts secret query parameters', () => {
  const msg = 'URGENT PayPal: Verify OTP immediately at https://paypa1-verify.xyz/auth?token=abc1234567890&email=u@x.com#secretCode';
  const extracted = extractUrlsFromText(msg);
  assert.equal(extracted.length >= 1, true);
  assert.equal(extracted[0].valid, true);
  assert.equal(extracted[0].hostname, 'paypa1-verify.xyz');

  const redacted = redactSensitiveUrl(extracted[0].normalizedUrl);
  assert.equal(redacted.includes('abc1234567890'), false);
  assert.equal(redacted.includes('secretCode'), false);
  assert.equal(redacted.includes('REDACTED'), true);
});

test('Explainable Risk Engine: detects social-engineering cues & brand mismatch without guaranteeing safety', () => {
  const risky = analyzeTapSafeSubmission({
    text: 'URGENT: Your PayPal account is suspended. Confirm OTP at https://paypa1-account-check.xyz/login?reset=secret123',
    inputType: 'text'
  });
  assert.ok([TAPSAFE_VERDICTS.KNOWN_MALICIOUS, TAPSAFE_VERDICTS.HIGH_RISK].includes(risky.verdict));
  assert.equal(risky.privacy.rawMessageRetained, false);
  assert.ok(risky.evidence.some((e) => e.signal.includes('Brand Mismatch')));

  const clean = analyzeTapSafeSubmission({
    url: 'https://example.com/docs',
    inputType: 'url'
  });
  assert.equal(clean.verdict, TAPSAFE_VERDICTS.NO_KNOWN_INDICATORS);
  assert.ok(clean.safetyDisclaimer.toLowerCase().includes('not a guarantee'));
});

test('Sandbox Egress Policy: lab_only permits only /api/lab-fixtures/* on labOrigin', async () => {
  const labOrigin = 'http://127.0.0.1:3000';

  const allowed = await evaluateWorkerEgress({
    requestUrl: 'http://127.0.0.1:3000/api/lab-fixtures/lookalike-login',
    labOrigin,
    mode: 'lab_only'
  });
  assert.equal(allowed.allowed, true);

  const blockedTargets = [
    'http://127.0.0.1:3000/api/history',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/internal',
    'https://evil-exfil.example/collect',
    'javascript:alert(1)'
  ];
  for (const url of blockedTargets) {
    const decision = await evaluateWorkerEgress({ requestUrl: url, labOrigin, mode: 'lab_only' });
    assert.equal(decision.allowed, false, `Expected ${url} to be blocked`);
  }

  // Public mode must still block IP literals/localhost without treating domain names as IPs
  const publicIpAllowed = await evaluateWorkerEgress({
    requestUrl: 'https://8.8.8.8/',
    labOrigin,
    mode: 'public_egress_filtered'
  });
  assert.equal(publicIpAllowed.allowed, true);

  const privateIpBlocked = await evaluateWorkerEgress({
    requestUrl: 'http://127.0.0.1:3000/',
    labOrigin,
    mode: 'public_egress_filtered'
  });
  assert.equal(privateIpBlocked.allowed, false);
});

test('Sandbox Manager: fails closed on arbitrary public URLs while lab-only mode is active', async () => {
  const res = await createSandboxSession({
    targetUrl: 'https://example.com',
    labOrigin: 'http://127.0.0.1:3000'
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 403);
});

test('Synthetic Lab Fixtures: required POC fixtures exist', () => {
  const list = listLabFixtures();
  const slugs = list.map((f) => f.slug);
  for (const required of ['benign-portal', 'lookalike-login', 'credential-trap', 'redirect-chain', 'download-lure', 'canary-ssrf']) {
    assert.ok(slugs.includes(required), `Missing fixture: ${required}`);
    assert.ok(getLabFixture(required), `Fixture ${required} must resolve`);
  }
});
