import crypto from 'node:crypto';
import { DisposableBrowserWorker, findBrowserExecutable } from './sandboxWorker.js';
import { getLabFixture } from './syntheticLabFixtures.js';
import { redactSensitiveUrl } from '../middleware/urlValidation.js';

const POLICY_VERSION = 'tapsafe-sandbox-v1.0-lab-contained';
const SESSION_TTL_MS = 120_000;
const MAX_CONCURRENT_SESSIONS = 3;

const globalStore = globalThis.__tapsafeSandboxStore || {
  sessions: new Map(),
  workers: new Map(),
  timers: new Map()
};
globalThis.__tapsafeSandboxStore = globalStore;

function sanitizeSession(session) {
  return {
    id: session.id,
    status: session.status,
    mode: session.mode,
    fixtureSlug: session.fixtureSlug || null,
    initialUrlRedacted: session.initialUrlRedacted,
    policyVersion: session.policyVersion,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    expiresAt: session.expiresAt,
    cleanupConfirmed: session.cleanupConfirmed,
    error: session.error || null,
    pageSummary: session.pageSummary || null,
    screenshotDataUrl: session.screenshotBase64
      ? `data:image/png;base64,${session.screenshotBase64}`
      : null,
    events: session.events
  };
}

export function getSandboxCapabilities() {
  const exe = findBrowserExecutable();
  const publicInspectionEnabled = process.env.TAPSAFE_ALLOW_PUBLIC_SANDBOX === 'true';
  return {
    available: Boolean(exe),
    policyVersion: POLICY_VERSION,
    labModeEnabled: true,
    publicInspectionEnabled,
    maxConcurrentSessions: MAX_CONCURRENT_SESSIONS,
    sessionTtlSeconds: SESSION_TTL_MS / 1000
  };
}

export async function createSandboxSession({ fixtureSlug, targetUrl, labOrigin, ownerUserId = null }) {
  const capabilities = getSandboxCapabilities();
  if (!capabilities.available) {
    return {
      ok: false,
      status: 503,
      error: 'Fail-closed: Disposable browser worker runtime is unavailable on this host.'
    };
  }

  const activeCount = Array.from(globalStore.sessions.values()).filter(
    (s) => s.status === 'running' || s.status === 'starting'
  ).length;
  if (activeCount >= MAX_CONCURRENT_SESSIONS) {
    return {
      ok: false,
      status: 429,
      error: `Sandbox capacity reached (${MAX_CONCURRENT_SESSIONS} active sessions max). Close an existing session first.`
    };
  }

  let resolvedTarget = null;
  let mode = 'lab_only';

  if (fixtureSlug) {
    const fixture = getLabFixture(fixtureSlug);
    if (!fixture) {
      return { ok: false, status: 400, error: `Unknown synthetic lab fixture "${fixtureSlug}"` };
    }
    resolvedTarget = `${labOrigin}/api/lab-fixtures/${fixture.slug}`;
  } else if (targetUrl) {
    // Only allow lab-origin /api/lab-fixtures/* unless public sandbox is explicitly opted in
    try {
      const parsed = new URL(targetUrl);
      const parsedOrigin = new URL(labOrigin);
      if (parsed.origin === parsedOrigin.origin && parsed.pathname.startsWith('/api/lab-fixtures/')) {
        resolvedTarget = parsed.toString();
      } else if (capabilities.publicInspectionEnabled) {
        mode = 'public_egress_filtered';
        resolvedTarget = parsed.toString();
      } else {
        return {
          ok: false,
          status: 403,
          error:
            'Fail-closed policy: Live remote browsing of arbitrary public URLs is disabled until dedicated VM/microVM isolation is enabled. Select a synthetic lab fixture to test containment.'
        };
      }
    } catch {
      return { ok: false, status: 400, error: 'Invalid target URL for sandbox session' };
    }
  } else {
    return { ok: false, status: 400, error: 'Either fixtureSlug or an allowlisted targetUrl is required' };
  }

  const sessionId = crypto.randomBytes(8).toString('hex');
  const now = Date.now();
  const session = {
    id: sessionId,
    ownerUserId,
    status: 'starting',
    mode,
    fixtureSlug: fixtureSlug || null,
    initialUrlRedacted: redactSensitiveUrl(resolvedTarget),
    policyVersion: POLICY_VERSION,
    startedAt: new Date(now).toISOString(),
    endedAt: null,
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    cleanupConfirmed: false,
    screenshotBase64: null,
    pageSummary: null,
    events: []
  };

  globalStore.sessions.set(sessionId, session);

  const worker = new DisposableBrowserWorker({
    sessionId,
    targetUrl: resolvedTarget,
    labOrigin,
    mode,
    onEvent: (evt) => {
      session.events.push({
        id: `${sessionId}-${session.events.length + 1}`,
        ...evt
      });
    }
  });
  globalStore.workers.set(sessionId, worker);

  const ttlTimer = setTimeout(() => {
    destroySandboxSession(sessionId, 'Session expired (wall-clock timeout)');
  }, SESSION_TTL_MS);
  globalStore.timers.set(sessionId, ttlTimer);

  try {
    const snapshot = await worker.start();
    session.status = 'running';
    session.screenshotBase64 = snapshot.screenshotBase64;
    session.pageSummary = snapshot.pageSummary;
    return { ok: true, status: 201, session: sanitizeSession(session) };
  } catch (err) {
    session.status = 'failed';
    session.error = err.message;
    await destroySandboxSession(sessionId, `Worker startup failed: ${err.message}`);
    return { ok: false, status: 503, error: `Sandbox failed closed: ${err.message}`, session: sanitizeSession(session) };
  }
}

export function getSandboxSession(sessionId) {
  const session = globalStore.sessions.get(sessionId);
  if (!session) return null;
  return sanitizeSession(session);
}

export async function runSandboxAction(sessionId, action) {
  const session = globalStore.sessions.get(sessionId);
  const worker = globalStore.workers.get(sessionId);
  if (!session || !worker || session.status !== 'running') {
    return { ok: false, status: 404, error: 'Active sandbox session not found' };
  }

  try {
    const snapshot = await worker.performAllowlistedAction(action);
    session.screenshotBase64 = snapshot.screenshotBase64;
    session.pageSummary = snapshot.pageSummary;
    return { ok: true, status: 200, session: sanitizeSession(session) };
  } catch (err) {
    return { ok: false, status: 400, error: err.message };
  }
}

export async function destroySandboxSession(sessionId, reason = 'Session closed by user') {
  const session = globalStore.sessions.get(sessionId);
  if (!session) return null;

  const timer = globalStore.timers.get(sessionId);
  if (timer) {
    clearTimeout(timer);
    globalStore.timers.delete(sessionId);
  }

  const worker = globalStore.workers.get(sessionId);
  let cleanupConfirmed = session.cleanupConfirmed;
  if (worker) {
    const res = await worker.destroy(reason);
    cleanupConfirmed = res.cleanupConfirmed;
    globalStore.workers.delete(sessionId);
  } else {
    cleanupConfirmed = true;
  }

  if (session.status !== 'failed') {
    session.status = 'destroyed';
  }
  session.endedAt = session.endedAt || new Date().toISOString();
  session.cleanupConfirmed = cleanupConfirmed;
  session.screenshotBase64 = null; // purge transient screenshot buffer on destroy

  return sanitizeSession(session);
}
