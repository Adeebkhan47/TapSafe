import { NextResponse } from 'next/server';
import dns from 'dns';
import http from 'http';
import https from 'https';
import { validateAndNormalizeUrl, isPrivateOrReservedIP, redactSensitiveUrl } from '@/lib/security/urlValidation';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { analyzeTapSafeSubmission } from '@backend/services/tapsafeAnalyzer.js';

function getClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return request.headers.get('x-real-ip') || '127.0.0.1';
}

function resolveDNS(hostname) {
  return new Promise((resolve) => {
    dns.lookup(hostname, { all: true }, (err, addresses) => {
      if (err || !addresses || addresses.length === 0) {
        resolve({
          active: false,
          ip: null,
          error: err ? err.code : 'NO_RECORDS',
          isPrivate: false
        });
      } else {
        const primary = addresses[0];
        const isPrivate = addresses.some((a) => isPrivateOrReservedIP(a.address));
        resolve({
          active: true,
          ip: primary.address,
          family: primary.family,
          allAddresses: addresses.map((a) => a.address),
          isPrivate
        });
      }
    });
  });
}

/**
 * Custom DNS lookup passed directly to http/https.request so every socket connection
 * validates the resolved IP at connection time (defending against DNS rebinding TOCTOU).
 */
function safeDnsLookup(hostname, options, callback) {
  let cb = callback;
  let opts = options;
  if (typeof options === 'function') {
    cb = options;
    opts = {};
  }

  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err || !addresses || addresses.length === 0) {
      return cb(err || new Error('DNS resolution returned no records'));
    }

    for (const addr of addresses) {
      if (isPrivateOrReservedIP(addr.address)) {
        const ssrfErr = new Error(`Blocked connection-time resolution to private/reserved IP (${addr.address})`);
        ssrfErr.code = 'SSRF_BLOCKED';
        return cb(ssrfErr);
      }
    }

    if (opts && opts.all) {
      return cb(null, addresses);
    }
    return cb(null, addresses[0].address, addresses[0].family);
  });
}

function getSSLCertDetails(hostname) {
  return new Promise((resolve) => {
    let completed = false;

    const req = https.request({
      hostname,
      port: 443,
      method: 'GET',
      path: '/',
      lookup: safeDnsLookup,
      servername: hostname,
      rejectUnauthorized: true,
      timeout: 3500,
      agent: false
    }, (res) => {
      if (completed) return;
      completed = true;
      const cert = res.socket.getPeerCertificate(true);

      if (cert && Object.keys(cert).length > 0) {
        resolve({
          hasCert: true,
          issuer: cert.issuer?.O || cert.issuer?.CN || 'Unknown Issuer',
          subject: cert.subject?.CN || hostname,
          validFrom: cert.valid_from,
          validTo: cert.valid_to,
          fingerprint: cert.fingerprint,
          serialNumber: cert.serialNumber,
          isExpired: new Date() > new Date(cert.valid_to),
          isSelfSigned: cert.issuer?.CN === cert.subject?.CN
        });
      } else {
        resolve({ hasCert: false, error: 'No certificate details returned' });
      }
      req.destroy();
    });

    req.on('error', (err) => {
      if (completed) return;
      completed = true;
      resolve({
        hasCert: false,
        error: err.code === 'SSRF_BLOCKED' ? err.message : `TLS verification failed: ${err.code || err.message}`
      });
    });

    req.on('timeout', () => {
      if (completed) return;
      completed = true;
      resolve({ hasCert: false, error: 'Connection timeout' });
      req.destroy();
    });

    req.end();
  });
}

function requestSingleHop(targetUrl) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return resolve({ ok: false, error: 'Malformed hop URL' });
    }

    const transport = parsed.protocol === 'https:' ? https : http;
    let settled = false;

    const req = transport.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: `${parsed.pathname}${parsed.search}`,
      method: 'GET',
      lookup: safeDnsLookup,
      servername: parsed.protocol === 'https:' ? parsed.hostname : undefined,
      rejectUnauthorized: true,
      timeout: 4000,
      agent: false,
      headers: {
        'User-Agent': 'TapSafe-Inspector/1.0'
      }
    }, (res) => {
      const chunks = [];
      let totalBytes = 0;
      const MAX_BYTES = 524288;

      res.on('data', (chunk) => {
        if (totalBytes < MAX_BYTES) {
          const remaining = MAX_BYTES - totalBytes;
          chunks.push(chunk.slice(0, remaining));
          totalBytes += chunk.length;
        } else {
          res.destroy();
        }
      });

      res.on('end', () => {
        if (settled) return;
        settled = true;
        resolve({
          ok: true,
          status: res.statusCode || 0,
          location: res.headers.location || null,
          body: Buffer.concat(chunks).toString('utf8')
        });
      });

      res.on('close', () => {
        if (settled) return;
        settled = true;
        resolve({
          ok: true,
          status: res.statusCode || 0,
          location: res.headers.location || null,
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        ssrfBlocked: err.code === 'SSRF_BLOCKED',
        error: err.code === 'SSRF_BLOCKED' ? err.message : `Connection failed: ${err.code || err.message}`
      });
    });

    req.on('timeout', () => {
      if (settled) return;
      settled = true;
      req.destroy();
      resolve({ ok: false, error: 'Inspection timed out' });
    });

    req.end();
  });
}

/**
 * Inspects redirects hop-by-hop with connection-time IP validation (max 5 hops).
 */
async function fetchAndAnalyzeWithRedirects(initialUrl) {
  const MAX_HOPS = 5;
  const redirectChain = [];
  let currentUrl = initialUrl;

  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const hopCheck = validateAndNormalizeUrl(currentUrl);
    if (!hopCheck.valid) {
      return {
        success: false,
        ssrfBlocked: true,
        error: `Redirect hop blocked: ${hopCheck.error}`,
        redirectChain
      };
    }

    const res = await requestSingleHop(hopCheck.normalizedUrl);
    if (!res.ok) {
      return {
        success: false,
        ssrfBlocked: Boolean(res.ssrfBlocked),
        error: res.error,
        redirectChain
      };
    }

    redirectChain.push({
      hop: hop + 1,
      status: res.status,
      hostname: hopCheck.hostname,
      redactedUrl: redactSensitiveUrl(hopCheck.normalizedUrl)
    });

    if (res.status >= 300 && res.status < 400 && res.location) {
      try {
        currentUrl = new URL(res.location, hopCheck.normalizedUrl).toString();
        continue;
      } catch {
        return {
          success: false,
          error: 'Malformed redirect location header',
          redirectChain
        };
      }
    }

    if (res.status < 200 || res.status >= 400) {
      return {
        success: false,
        status: res.status,
        redirectChain
      };
    }

    const html = res.body || '';
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim().slice(0, 200) : 'No Title Found';
    const hasPasswordInput = /<input[^>]*type=["']password["']/i.test(html);
    const loginFormsCount = (html.match(/<form[^>]*>/gi) || []).length;
    const hasMetaRedirect = /http-equiv=["']refresh["']/i.test(html);
    const hasScriptRedirect = /window\.location|document\.location|location\.replace/i.test(html);

    const formActionMatches = Array.from(html.matchAll(/<form[^>]*action=["']([^"']+)["']/gi));
    const hasExternalForm = formActionMatches.some((m) => {
      try {
        const actionUrl = new URL(m[1], hopCheck.normalizedUrl);
        return actionUrl.hostname.toLowerCase() !== hopCheck.hostname;
      } catch {
        return false;
      }
    });

    return {
      success: true,
      title,
      finalHostname: hopCheck.hostname,
      finalRedactedUrl: redactSensitiveUrl(hopCheck.normalizedUrl),
      hasPasswordInput,
      loginFormsCount,
      hasMetaRedirect,
      hasScriptRedirect,
      hasExternalForm,
      redirectChain
    };
  }

  return {
    success: false,
    error: 'Redirect limit exceeded (possible redirect loop)',
    redirectChain
  };
}

export async function POST(request) {
  try {
    const clientIp = getClientIp(request);
    const limit = checkRateLimit(`analyze_${clientIp}`, 60, 60000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'Too many analysis requests. Please try again later.' },
        { status: 429 }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const { url, text, inputType = 'url', performNetworkProbe = true } = body || {};

    // Support text-only / message intake analysis as well as direct URL deep scan
    if (!url && !text) {
      return NextResponse.json({ error: 'URL or message text is required' }, { status: 400 });
    }

    const preAnalysis = analyzeTapSafeSubmission({ text, url, inputType });
    const firstValidIndicator = preAnalysis.extractedIndicators.find((i) => i.valid);

    if (!firstValidIndicator) {
      return NextResponse.json({
        hostname: null,
        dns: { active: false, isPrivate: false },
        ssl: { hasCert: false, error: 'No valid public HTTP(S) destination extracted' },
        page: { success: false, error: 'Skipped network probe' },
        redirectChain: [],
        tapsafe: preAnalysis
      });
    }

    const targetUrl = firstValidIndicator.normalizedUrl;
    const validation = validateAndNormalizeUrl(targetUrl);
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error, tapsafe: preAnalysis }, { status: 400 });
    }

    const { hostname, normalizedUrl } = validation;

    if (!performNetworkProbe) {
      return NextResponse.json({
        hostname,
        dns: null,
        ssl: null,
        page: null,
        redirectChain: [],
        tapsafe: preAnalysis
      });
    }

    const dnsResult = await resolveDNS(hostname);
    if (dnsResult.isPrivate) {
      return NextResponse.json(
        {
          hostname,
          error: 'Access to private or reserved IP address is forbidden for security reasons',
          dns: dnsResult,
          ssl: { hasCert: false, error: 'Restricted target' },
          page: { success: false, error: 'Restricted target' },
          redirectChain: []
        },
        { status: 403 }
      );
    }

    const [sslResult, pageAnalysis] = await Promise.all([
      validation.protocol === 'https'
        ? getSSLCertDetails(hostname)
        : Promise.resolve({ hasCert: false, error: 'Target uses plaintext HTTP (no TLS)' }),
      fetchAndAnalyzeWithRedirects(normalizedUrl)
    ]);

    if (pageAnalysis.ssrfBlocked) {
      return NextResponse.json(
        {
          hostname,
          error: pageAnalysis.error,
          dns: dnsResult,
          ssl: sslResult,
          page: pageAnalysis,
          redirectChain: pageAnalysis.redirectChain || []
        },
        { status: 403 }
      );
    }

    const enrichedAnalysis = analyzeTapSafeSubmission({
      text,
      url: normalizedUrl,
      inputType,
      deepScanData: {
        hostname,
        dns: dnsResult,
        ssl: sslResult,
        page: pageAnalysis,
        redirectChain: pageAnalysis.redirectChain || []
      }
    });

    return NextResponse.json({
      hostname,
      dns: dnsResult,
      ssl: sslResult,
      page: pageAnalysis,
      redirectChain: pageAnalysis.redirectChain || [],
      tapsafe: enrichedAnalysis
    });
  } catch (err) {
    console.error('Error in deep scan API:', err);
    return NextResponse.json({ error: 'Internal server error processing analysis' }, { status: 500 });
  }
}
