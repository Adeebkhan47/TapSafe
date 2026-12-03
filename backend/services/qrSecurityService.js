import dns from 'dns/promises';
import net from 'net';
import { extractModelFeatures } from './phishingEngine.js';
import { isPrivateOrReservedIP } from '../middleware/urlValidation.js';

/**
 * Perform safe static & network inspection of a QR payload URL.
 * Prevents SSRF across IPv4/IPv6 and enforces scheme & length bounds.
 */
export async function inspectQrUrl(rawUrl) {
  const result = {
    url: rawUrl,
    isValidUrl: false,
    scheme: '',
    hostname: '',
    isUnicodeOrHomograph: false,
    isSsrfRisk: false,
    threatScore: 0,
    verdict: 'SAFE',
    heuristicChecks: [],
    redirectChain: [],
    dnsResolution: null
  };

  try {
    const parsed = new URL(rawUrl);
    result.isValidUrl = true;
    result.scheme = parsed.protocol;
    result.hostname = parsed.hostname;

    // Reject non-http(s) schemes immediately (e.g. file:, javascript:, data:, intent:)
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      result.heuristicChecks.push(`Prohibited URL scheme: ${parsed.protocol}`);
      result.verdict = 'DANGEROUS';
      result.threatScore = 95;
      return result;
    }

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      (net.isIP(host) && isPrivateOrReservedIP(host))
    ) {
      result.isSsrfRisk = true;
      result.heuristicChecks.push(`SSRF Target Blocked: Destination is private/internal host ${parsed.hostname}`);
      result.verdict = 'BLOCKED_SSRF';
      result.threatScore = 100;
      return result;
    }

    // Check for Punycode / Homograph tricks
    if (parsed.hostname.startsWith('xn--') || /[^\x00-\x7F]/.test(parsed.hostname)) {
      result.isUnicodeOrHomograph = true;
      result.heuristicChecks.push('Punycode / Homograph domain character spoof detected');
      result.threatScore += 35;
    }

    // DNS resolution (IPv4 + IPv6) with anti-SSRF verification
    try {
      const records = await dns.lookup(parsed.hostname, { all: true });
      const addresses = records.map((r) => r.address);
      result.dnsResolution = addresses;
      for (const ip of addresses) {
        if (isPrivateOrReservedIP(ip)) {
          result.isSsrfRisk = true;
          result.heuristicChecks.push(`SSRF Target Blocked: Resolved to reserved/internal IP ${ip}`);
          result.verdict = 'BLOCKED_SSRF';
          result.threatScore = 100;
          return result;
        }
      }
    } catch {
      result.heuristicChecks.push('Domain DNS resolution failed or NXDOMAIN');
    }

    // Run shared ML Heuristics engine
    try {
      const features = extractModelFeatures(rawUrl);
      if (features) {
        result.heuristicChecks.push(`Features extracted: ${Object.keys(features).length} signals`);
      }
    } catch {
      // Heuristic fallback
    }

    if (result.threatScore >= 60) {
      result.verdict = 'DANGEROUS';
    } else if (result.threatScore >= 30) {
      result.verdict = 'SUSPICIOUS';
    } else {
      result.verdict = 'BENIGN';
    }

    return result;
  } catch (err) {
    result.heuristicChecks.push(`Malformed URL payload: ${err.message}`);
    result.verdict = 'MALFORMED';
    return result;
  }
}
