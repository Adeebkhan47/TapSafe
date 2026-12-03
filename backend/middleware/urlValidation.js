const SENSITIVE_QUERY_KEYS = new Set([
  'token', 'access_token', 'id_token', 'refresh_token', 'auth', 'authorization',
  'code', 'otp', 'pin', 'password', 'passwd', 'pass', 'pwd', 'secret',
  'key', 'api_key', 'apikey', 'session', 'sessionid', 'sid', 'sig',
  'signature', 'invite', 'invitation', 'reset', 'reset_token', 'magic'
]);

function isIPv4(str) {
  if (!str || typeof str !== 'string') return false;
  const parts = str.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);
}

/**
 * Expands a compressed IPv6 string into 8 16-bit hex groups for unambiguous CIDR checks.
 */
function parseIPv6Groups(ip) {
  if (!ip || typeof ip !== 'string' || !ip.includes(':')) return null;
  let clean = ip.split('%')[0].toLowerCase();
  if (clean.includes('.')) {
    const lastColon = clean.lastIndexOf(':');
    const v4Part = clean.slice(lastColon + 1);
    if (!isIPv4(v4Part)) return null;
    const octets = v4Part.split('.').map((n) => parseInt(n, 10));
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    clean = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = clean.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (left.some((g) => !/^[0-9a-f]{1,4}$/.test(g)) || right.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) {
    return null;
  }

  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && missing < 0) return null;

  const full = [
    ...left,
    ...Array(Math.max(0, missing)).fill('0'),
    ...right
  ];
  if (full.length !== 8) return null;

  const groups = full.map((g) => parseInt(g, 16));
  if (groups.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return groups;
}

function isIPv6(str) {
  return parseIPv6Groups(str) !== null;
}

function isIP(str) {
  if (isIPv4(str)) return 4;
  if (isIPv6(str)) return 6;
  return 0;
}

/**
 * Checks if an IP string is a private, loopback, link-local, multicast, or reserved range.
 * Helps prevent SSRF across IPv4 and IPv6 (including mapped and hex-mapped forms).
 */
export function isPrivateOrReservedIP(ip) {
  if (!ip || typeof ip !== 'string') return true;
  const trimmed = ip.trim().replace(/^\[|\]$/g, '').split('%')[0];

  // IPv4 checks
  if (isIPv4(trimmed)) {
    const parts = trimmed.split('.').map((p) => parseInt(p, 10));
    if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
      return true;
    }

    // 0.0.0.0/8 ("This" network)
    if (parts[0] === 0) return true;
    // 10.0.0.0/8 (RFC 1918)
    if (parts[0] === 10) return true;
    // 100.64.0.0/10 (Carrier-grade NAT / RFC 6598)
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    // 127.0.0.0/8 (Loopback)
    if (parts[0] === 127) return true;
    // 169.254.0.0/16 (Link-local & cloud metadata)
    if (parts[0] === 169 && parts[1] === 254) return true;
    // 172.16.0.0/12 (RFC 1918)
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    // 192.0.0.0/24 (IETF protocol assignments)
    if (parts[0] === 192 && parts[1] === 0 && parts[2] === 0) return true;
    // 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 (TEST-NET)
    if (parts[0] === 192 && parts[1] === 0 && parts[2] === 2) return true;
    if (parts[0] === 198 && parts[1] === 51 && parts[2] === 100) return true;
    if (parts[0] === 203 && parts[1] === 0 && parts[2] === 113) return true;
    // 192.168.0.0/16 (RFC 1918)
    if (parts[0] === 192 && parts[1] === 168) return true;
    // 198.18.0.0/15 (Benchmarking)
    if (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)) return true;
    // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Broadcast)
    if (parts[0] >= 224) return true;

    return false;
  }

  // IPv6 checks
  if (isIPv6(trimmed)) {
    const groups = parseIPv6Groups(trimmed);
    if (!groups) return true;

    const isAllZeroPrefix = groups.slice(0, 7).every((g) => g === 0);
    // :: unspecified & ::1 loopback
    if (isAllZeroPrefix && (groups[7] === 0 || groups[7] === 1)) return true;

    // ::ffff:0:0/96 IPv4-mapped IPv6 & ::0:0/96 IPv4-compatible IPv6
    const isV4Mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    const isV4Compatible = groups.slice(0, 6).every((g) => g === 0) && !(groups[6] === 0 && groups[7] <= 1);
    if (isV4Mapped || isV4Compatible) {
      const v4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
      return isPrivateOrReservedIP(v4);
    }

    // 64:ff9b::/96 & 64:ff9b:1::/48 NAT64
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && (groups[2] === 0 || groups[2] === 1)) {
      const v4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
      return isPrivateOrReservedIP(v4);
    }

    // 100::/64 discard-only
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true;
    // 2001:db8::/32 documentation
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true;
    // fc00::/7 unique local
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    // fe80::/10 link-local
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
    // fec0::/10 deprecated site-local
    if ((groups[0] & 0xffc0) === 0xfec0) return true;
    // ff00::/8 multicast
    if ((groups[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

/**
 * Validates and normalizes an HTTP or HTTPS URL.
 * Rejects javascript:, file:, data:, intent:, blob:, ftp:, and invalid formats BEFORE normalization.
 */
export function validateAndNormalizeUrl(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') {
    return { valid: false, error: 'URL is required and must be a string' };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL is required' };
  }
  if (trimmed.length > 2048) {
    return { valid: false, error: 'URL exceeds maximum length of 2048 characters' };
  }

  // Reject explicit non-HTTP(S) schemes before attempting to prepend https://
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return {
        valid: false,
        rejectedScheme: scheme,
        error: `Unsupported or dangerous URL scheme "${scheme}:". Only HTTP and HTTPS are permitted.`
      };
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      return { valid: false, error: 'Malformed HTTP(S) URL' };
    }
  }

  const urlToParse = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(urlToParse);
  } catch {
    return { valid: false, error: 'Malformed URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only HTTP and HTTPS protocols are permitted' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname.length > 255) {
    return { valid: false, error: 'Invalid hostname in URL' };
  }

  const unbracketedHost = hostname.replace(/^\[|\]$/g, '');
  if (isIP(unbracketedHost) && isPrivateOrReservedIP(unbracketedHost)) {
    return { valid: false, error: 'Access to private, loopback, or reserved IP addresses is prohibited' };
  }

  // Block obvious internal hosts directly
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    hostname === '169.254.169.254'
  ) {
    return { valid: false, error: 'Access to local or internal metadata addresses is prohibited' };
  }

  return {
    valid: true,
    originalUrl: trimmed,
    normalizedUrl: parsed.toString(),
    redactedUrl: redactSensitiveUrl(parsed.toString()),
    hostname,
    protocol: parsed.protocol.replace(':', ''),
    hasUserInfo: Boolean(parsed.username || parsed.password)
  };
}

/**
 * Redacts likely sensitive tokens/OTPs/reset codes from URL query parameters and fragments
 * before persisting reports or logs.
 */
export function redactSensitiveUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = parsed.username ? '[REDACTED]' : '';
      parsed.password = parsed.password ? '[REDACTED]' : '';
    }
    for (const [k, v] of parsed.searchParams.entries()) {
      const lowerKey = k.toLowerCase();
      const looksLikeSecretToken =
        SENSITIVE_QUERY_KEYS.has(lowerKey) ||
        lowerKey.includes('token') ||
        lowerKey.includes('secret') ||
        lowerKey.includes('pass') ||
        lowerKey.includes('auth') ||
        (v && v.length >= 24 && /^[A-Za-z0-9._\-+/=]+$/.test(v));
      if (looksLikeSecretToken) {
        parsed.searchParams.set(k, '[REDACTED]');
      }
    }
    if (parsed.hash && parsed.hash.length > 1) {
      parsed.hash = '#[REDACTED]';
    }
    return parsed.toString();
  } catch {
    return String(rawUrl || '').slice(0, 200);
  }
}

/**
 * Extracts explicit HTTP(S) URLs, dangerous-scheme URIs, and bare domain links from pasted text.
 */
export function extractUrlsFromText(text) {
  if (!text || typeof text !== 'string') return [];

  const candidates = new Set();
  const dangerousSchemes = text.match(/\b(?:javascript|data|file|intent|vbscript|ftp|blob):[^\s<>"']+/gi) || [];
  for (const item of dangerousSchemes) {
    candidates.add(item.replace(/[),.;!?]+$/, ''));
  }

  const httpMatches = text.match(/https?:\/\/[^\s<>"'`]+/gi) || [];
  for (const item of httpMatches) {
    candidates.add(item.replace(/[),.;!?]+$/, ''));
  }

  // Also capture bare domain/path links like bit.ly/abc or verify-paypal.xyz/login
  const bareMatches = text.match(/\b(?:[a-zA-Z0-9-]+\.)+(?:com|net|org|io|co|xyz|top|tk|ml|ga|cf|gq|click|vip|icu|ly|gl|me|info|biz|ru|cn|us|uk|edu|gov)(?:\/[^\s<>"'`]*)?/gi) || [];
  for (const item of bareMatches) {
    const cleaned = item.replace(/[),.;!?]+$/, '');
    const alreadyCaptured = Array.from(candidates).some((c) => c.includes(cleaned));
    if (!alreadyCaptured) {
      candidates.add(cleaned);
    }
  }

  return Array.from(candidates).slice(0, 20).map((raw) => {
    const validation = validateAndNormalizeUrl(raw);
    return {
      raw,
      ...validation
    };
  });
}

