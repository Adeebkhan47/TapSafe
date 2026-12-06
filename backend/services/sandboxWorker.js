import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns/promises';
import { spawn } from 'node:child_process';
import { isPrivateOrReservedIP, redactSensitiveUrl } from '../middleware/urlValidation.js';

const CANDIDATE_BROWSER_PATHS = [
  process.env.TAPSAFE_BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome'
].filter(Boolean);

export function findBrowserExecutable() {
  for (const p of CANDIDATE_BROWSER_PATHS) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // continue searching
    }
  }
  return null;
}

const DOM_CONTAINMENT_HOOK = `
(() => {
  const report = (type, detail) => {
    try {
      if (typeof window.__tapsafeReport === 'function') {
        window.__tapsafeReport(JSON.stringify({ type, detail }));
      }
    } catch {}
  };

  // Block all form submissions and flag password/OTP/payment fields without reading input values
  const classifyForm = (form) => {
    const inputs = Array.from(form.querySelectorAll('input, select, textarea'));
    const hasPasswordField = inputs.some((el) => (el.type || '').toLowerCase() === 'password');
    const hasOtpOrPaymentField = inputs.some((el) => {
      const hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();
      return /otp|code|2fa|mfa|pin|cvv|card|routing|ssn/.test(hint);
    });
    let actionHost = '';
    try {
      actionHost = new URL(form.getAttribute('action') || window.location.href, window.location.href).host;
    } catch {
      actionHost = 'unknown';
    }
    return { actionHost, hasPasswordField, hasOtpOrPaymentField, fieldCount: inputs.length };
  };

  document.addEventListener('DOMContentLoaded', () => {
    const forms = Array.from(document.querySelectorAll('form'));
    forms.forEach((f) => {
      report('form_detected', classifyForm(f));
    });
  });

  document.addEventListener('submit', (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    const form = e.target;
    report('form_blocked', classifyForm(form));
    return false;
  }, true);

  const origSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    report('form_blocked', classifyForm(this));
    return undefined;
  };
  void origSubmit;

  // Block window.open popups
  window.open = function (url) {
    report('popup_blocked', { targetHost: (() => { try { return new URL(url, location.href).host; } catch { return 'unknown'; } })() });
    return null;
  };

  // Block clipboard read/write
  if (navigator.clipboard) {
    const denyClip = (op) => () => {
      report('clipboard_blocked', { operation: op });
      return Promise.reject(new DOMException('Blocked by TapSafe containment policy', 'NotAllowedError'));
    };
    try {
      Object.defineProperty(navigator.clipboard, 'readText', { value: denyClip('readText'), configurable: true });
      Object.defineProperty(navigator.clipboard, 'writeText', { value: denyClip('writeText'), configurable: true });
    } catch {}
  }

  // Block geolocation, mediaDevices, and notifications
  if (navigator.geolocation) {
    try {
      navigator.geolocation.getCurrentPosition = (_ok, err) => {
        report('permission_blocked', { permission: 'geolocation' });
        if (typeof err === 'function') err({ code: 1, message: 'Blocked by TapSafe containment policy' });
      };
    } catch {}
  }

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try {
      navigator.mediaDevices.getUserMedia = () => {
        report('permission_blocked', { permission: 'camera_or_microphone' });
        return Promise.reject(new DOMException('Blocked by TapSafe containment policy', 'NotAllowedError'));
      };
    } catch {}
  }

  if (typeof Notification !== 'undefined') {
    try {
      Notification.requestPermission = () => {
        report('permission_blocked', { permission: 'notifications' });
        return Promise.resolve('denied');
      };
    } catch {}
  }
})();
`;

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  connect(timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Timed out connecting to sandbox browser CDP'));
      }, timeoutMs);

      this.ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });

      this.ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(err?.error || new Error('WebSocket error connecting to CDP'));
      });

      this.ws.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            const { resolve: res, reject: rej } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) rej(new Error(msg.error.message || 'CDP command error'));
            else res(msg.result);
          } else if (msg.method) {
            const handlers = this.listeners.get(msg.method) || [];
            for (const h of handlers) {
              try {
                h(msg.params || {});
              } catch {
                // ignore listener errors
              }
            }
          }
        } catch {
          // ignore malformed frames
        }
      });
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(handler);
  }

  send(method, params = {}, timeoutMs = 8000) {
    if (this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP socket is not open'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Evaluates whether a worker request URL is permitted by the active containment mode.
 * In `lab_only` mode, ONLY requests to the explicit local `/api/lab-fixtures/*` path on the
 * expected labOrigin are permitted. Everything else (private networks, metadata, /api/history,
 * external domains, non-HTTP schemes) is denied at the CDP Fetch boundary.
 */
export async function evaluateWorkerEgress({ requestUrl, labOrigin, mode = 'lab_only' }) {
  // Allow benign inline data:text/plain or image? No — deny non-http(s) except safe empty about:blank
  if (requestUrl === 'about:blank') {
    return { allowed: true, reason: 'Blank initial target' };
  }

  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return { allowed: false, reason: 'Malformed request URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: `Prohibited scheme ${parsed.protocol}` };
  }

  if (mode === 'lab_only') {
    let parsedLab;
    try {
      parsedLab = new URL(labOrigin);
    } catch {
      return { allowed: false, reason: 'Invalid lab origin configuration' };
    }

    const sameOrigin = parsed.origin === parsedLab.origin;
    const isLabPath = parsed.pathname.startsWith('/api/lab-fixtures/');
    if (sameOrigin && isLabPath) {
      return { allowed: true, reason: 'Synthetic lab fixture allowlisted' };
    }
    return {
      allowed: false,
      reason: `Blocked by lab-only egress containment (${parsed.host}${parsed.pathname})`
    };
  }

  // Public inspection mode: strict connection-time DNS & IP validation
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    (net.isIP(host) && isPrivateOrReservedIP(host))
  ) {
    return { allowed: false, reason: `Private or reserved destination blocked (${host})` };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { allowed: false, reason: 'DNS resolution failed' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIP(rec.address)) {
        return { allowed: false, reason: `DNS resolved to private/reserved IP (${rec.address})` };
      }
    }
    return { allowed: true, reason: `Public IP verified (${records[0].address})` };
  } catch {
    return { allowed: false, reason: 'DNS resolution failed at egress boundary' };
  }
}

/**
 * Spawns a disposable headless Chromium/Edge worker for a single inspection session.
 */
export class DisposableBrowserWorker {
  constructor({ sessionId, targetUrl, labOrigin, mode = 'lab_only', onEvent }) {
    this.sessionId = sessionId;
    this.targetUrl = targetUrl;
    this.labOrigin = labOrigin;
    this.mode = mode;
    this.onEvent = onEvent;
    this.proc = null;
    this.cdp = null;
    this.browserCdp = null;
    this.profileDir = null;
    this.destroyed = false;
  }

  emit(eventType, decision, data = {}) {
    if (typeof this.onEvent === 'function') {
      this.onEvent({
        sessionId: this.sessionId,
        timestamp: new Date().toISOString(),
        eventType,
        decision,
        ...data
      });
    }
  }

  async start() {
    const exe = findBrowserExecutable();
    if (!exe) {
      throw new Error('No Chromium/Edge browser executable found for disposable sandbox worker');
    }

    this.profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `tapsafe-worker-${this.sessionId}-`));

    const args = [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${this.profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--disable-background-networking',
      '--disable-default-apps',
      '--disable-gpu',
      '--mute-audio',
      '--window-size=1280,800',
      ...(process.env.TAPSAFE_DISABLE_CHROMIUM_SANDBOX === 'true' ? ['--no-sandbox'] : []),
      'about:blank'
    ];

    this.proc = spawn(exe, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });

    const browserWsUrl = await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for headless browser DevTools endpoint'));
      }, 10000);

      this.proc.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString();
        const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });

      this.proc.on('exit', (code) => {
        clearTimeout(timer);
        if (!this.destroyed) {
          reject(new Error(`Sandbox browser exited prematurely with code ${code}`));
        }
      });
    });

    this.browserCdp = new CdpClient(browserWsUrl);
    await this.browserCdp.connect();

    // Find the initial page target and attach directly via HTTP /json/list on the same port
    const debugPortUrl = new URL(browserWsUrl);
    const listRes = await fetch(`http://127.0.0.1:${debugPortUrl.port}/json/list`);
    const targets = await listRes.json();
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget) {
      throw new Error('No page target available in disposable browser');
    }

    this.cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await this.cdp.connect();

    // Enable instrumentation & containment controls
    await this.cdp.send('Page.enable');
    await this.cdp.send('Network.enable');
    await this.cdp.send('Runtime.enable');
    await this.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    await this.browserCdp.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    await this.browserCdp.send('Target.setDiscoverTargets', { discover: true });

    // Deny all browser permissions
    try {
      await this.browserCdp.send('Browser.resetPermissions');
    } catch {
      // ignore if unsupported
    }

    // Bind containment callback for DOM instrumentation hooks
    await this.cdp.send('Runtime.addBinding', { name: '__tapsafeReport' });
    await this.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: DOM_CONTAINMENT_HOOK });

    this.cdp.on('Runtime.bindingCalled', ({ name, payload }) => {
      if (name !== '__tapsafeReport') return;
      try {
        const parsed = JSON.parse(payload);
        const decision = parsed.type === 'form_detected' ? 'observed' : 'blocked';
        this.emit(parsed.type, decision, {
          host: parsed.detail?.actionHost || parsed.detail?.targetHost || 'page',
          reason: `Enforced by sandbox DOM containment (${parsed.type})`,
          evidenceMetadata: parsed.detail || {}
        });
      } catch {
        // ignore malformed hook payload
      }
    });

    // Block popups created as new targets
    this.browserCdp.on('Target.targetCreated', async ({ targetInfo }) => {
      if (targetInfo && targetInfo.type === 'page' && targetInfo.targetId !== pageTarget.id) {
        let host = 'unknown';
        try {
          host = new URL(targetInfo.url).host || 'unknown';
        } catch {
          // ignore
        }
        this.emit('popup_blocked', 'blocked', {
          host,
          reason: 'Popup/new-tab creation blocked by sandbox policy'
        });
        try {
          await this.browserCdp.send('Target.closeTarget', { targetId: targetInfo.targetId });
        } catch {
          // ignore
        }
      }
    });

    // Record denied downloads
    this.cdp.on('Page.downloadWillBegin', (params) => {
      let host = 'unknown';
      try {
        host = new URL(params.url).host || 'unknown';
      } catch {
        // ignore
      }
      this.emit('download_blocked', 'blocked', {
        host,
        reason: `Download blocked (${params.suggestedFilename || 'unnamed file'})`,
        evidenceMetadata: { suggestedFilename: params.suggestedFilename || 'unknown' }
      });
    });

    // Auto-dismiss JS alerts/confirms/prompts
    this.cdp.on('Page.javascriptDialogOpening', async (params) => {
      this.emit('dialog_blocked', 'blocked', {
        host: 'page',
        reason: `JavaScript ${params.type} dialog dismissed automatically`
      });
      try {
        await this.cdp.send('Page.handleJavaScriptDialog', { accept: false });
      } catch {
        // ignore
      }
    });

    // Track redirects
    this.cdp.on('Network.requestWillBeSent', (params) => {
      if (params.redirectResponse) {
        let fromHost = 'unknown';
        let toHost = 'unknown';
        try {
          fromHost = new URL(params.redirectResponse.url).host;
          toHost = new URL(params.request.url).host;
        } catch {
          // ignore
        }
        this.emit('redirect', 'observed', {
          host: toHost,
          reason: `HTTP ${params.redirectResponse.status} redirect from ${fromHost} to ${toHost}`,
          evidenceMetadata: {
            status: params.redirectResponse.status,
            from: redactSensitiveUrl(params.redirectResponse.url),
            to: redactSensitiveUrl(params.request.url)
          }
        });
      }
    });

    // Mandatory request-level egress enforcement
    this.cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
      const decision = await evaluateWorkerEgress({
        requestUrl: request.url,
        labOrigin: this.labOrigin,
        mode: this.mode
      });

      let host = 'unknown';
      try {
        host = new URL(request.url).host || 'unknown';
      } catch {
        // ignore
      }

      if (decision.allowed) {
        this.emit('request_allowed', 'allowed', {
          host,
          reason: decision.reason,
          evidenceMetadata: {
            method: request.method,
            url: redactSensitiveUrl(request.url)
          }
        });
        try {
          await this.cdp.send('Fetch.continueRequest', { requestId });
        } catch {
          // ignore if closed
        }
      } else {
        this.emit('egress_blocked', 'blocked', {
          host,
          reason: decision.reason,
          evidenceMetadata: {
            method: request.method,
            url: redactSensitiveUrl(request.url)
          }
        });
        try {
          await this.cdp.send('Fetch.failRequest', { requestId, errorReason: 'AccessDenied' });
        } catch {
          // ignore if closed
        }
      }
    });

    this.emit('session_started', 'observed', {
      host: new URL(this.targetUrl).host,
      reason: `Disposable headless worker started in ${this.mode} containment mode`
    });

    // Navigate to target URL
    await this.cdp.send('Page.navigate', { url: this.targetUrl });
    await new Promise((r) => setTimeout(r, 900));

    return this.captureInspectionSnapshot();
  }

  async captureInspectionSnapshot() {
    if (this.destroyed || !this.cdp) {
      throw new Error('Worker is no longer active');
    }

    const screenshotRes = await this.cdp.send('Page.captureScreenshot', { format: 'png' });
    const summaryRes = await this.cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        title: document.title || '',
        url: window.location.href,
        formCount: document.querySelectorAll('form').length,
        passwordFields: document.querySelectorAll('input[type="password"]').length,
        textPreview: (document.body?.innerText || '').trim().slice(0, 400)
      }))()`
    });

    const summary = summaryRes?.result?.value || {};
    this.emit('navigation', 'observed', {
      host: (() => { try { return new URL(summary.url || this.targetUrl).host; } catch { return 'unknown'; } })(),
      reason: `Rendered page "${summary.title || 'Untitled'}"`,
      evidenceMetadata: {
        title: summary.title || 'Untitled',
        formCount: summary.formCount || 0,
        passwordFields: summary.passwordFields || 0
      }
    });

    return {
      screenshotBase64: screenshotRes.data,
      pageSummary: {
        title: summary.title || 'Untitled',
        finalUrlRedacted: redactSensitiveUrl(summary.url || this.targetUrl),
        formCount: summary.formCount || 0,
        passwordFields: summary.passwordFields || 0,
        textPreview: summary.textPreview || ''
      }
    };
  }

  async performAllowlistedAction(action) {
    if (this.destroyed || !this.cdp) {
      throw new Error('Worker session is closed');
    }

    if (action === 'scroll_down') {
      await this.cdp.send('Runtime.evaluate', { expression: 'window.scrollBy(0, 320);' });
      this.emit('user_action', 'allowed', { host: 'page', reason: 'Scrolled down 320px' });
    } else if (action === 'scroll_up') {
      await this.cdp.send('Runtime.evaluate', { expression: 'window.scrollBy(0, -320);' });
      this.emit('user_action', 'allowed', { host: 'page', reason: 'Scrolled up 320px' });
    } else if (action === 'test_form_block') {
      await this.cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const form = document.querySelector('form');
          if (!form) return false;
          const btn = form.querySelector('button[type="submit"], input[type="submit"]');
          if (btn) btn.click();
          else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          return true;
        })()`
      });
    } else {
      throw new Error(`Unsupported or disallowed sandbox action: ${action}`);
    }

    await new Promise((r) => setTimeout(r, 350));
    return this.captureInspectionSnapshot();
  }

  async destroy(reason = 'Session closed by user') {
    if (this.destroyed) return { cleanupConfirmed: true };
    this.destroyed = true;

    try {
      if (this.browserCdp) {
        await Promise.race([
          this.browserCdp.send('Browser.close'),
          new Promise((r) => setTimeout(r, 600))
        ]);
      }
    } catch {
      // ignore
    }

    try {
      this.cdp?.close();
    } catch {
      // ignore
    }
    try {
      this.browserCdp?.close();
    } catch {
      // ignore
    }

    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill('SIGKILL');
      } catch {
        try {
          this.proc.kill();
        } catch {
          // ignore
        }
      }
    }

    // Wait briefly for Windows child processes to release profile handles before deleting ephemeral dir
    let cleanupConfirmed = false;
    if (this.profileDir) {
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          fs.rmSync(this.profileDir, { recursive: true, force: true });
          cleanupConfirmed = !fs.existsSync(this.profileDir);
          if (cleanupConfirmed) break;
        } catch {
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    } else {
      cleanupConfirmed = true;
    }

    this.emit('worker_destroyed', 'observed', {
      host: 'sandbox-worker',
      reason: `${reason} (profile cleanup confirmed: ${cleanupConfirmed})`
    });

    return { cleanupConfirmed };
  }
}
