import { analyzeURL } from './phishingEngine.js';
import { extractUrlsFromText, redactSensitiveUrl, validateAndNormalizeUrl } from '../middleware/urlValidation.js';

export const TAPSAFE_VERDICTS = {
  KNOWN_MALICIOUS: 'Known malicious',
  HIGH_RISK: 'High risk',
  SUSPICIOUS: 'Suspicious',
  NO_KNOWN_INDICATORS: 'No known indicators',
  UNABLE_TO_ASSESS: 'Unable to assess'
};

export const SAFETY_LIMITATION_NOTE =
  'A "No known indicators" result means no analyzed risk signals matched. It is not a guarantee that a destination is safe or legitimate.';

const URGENCY_PATTERNS = [
  { regex: /\b(suspended|locked|deactivated|disabled|terminated|frozen|restricted)\b/i, label: 'Account suspension/lock threat' },
  { regex: /\b(urgent|immediately|within\s+\d+\s*(hours?|hrs?|minutes?|mins?)|action required|final notice|last warning)\b/i, label: 'Time-pressure urgency cue' },
  { regex: /\b(unauthorized|unusual sign-?in|security alert|compromised|breach)\b/i, label: 'Fear/security-alert trigger' }
];

const SENSITIVE_ACTION_PATTERNS = [
  { regex: /\b(otp|one[- ]time\s*(?:code|password|pin)|verification\s*code|2fa|mfa)\b/i, label: 'OTP / verification code request' },
  { regex: /\b(password|passcode|pin|cvv|card\s*number|credit\s*card|bank\s*account|routing\s*number|ssn)\b/i, label: 'Credential or payment detail request' },
  { regex: /\b(verify\s*(?:your\s*)?(?:account|identity)|confirm\s*(?:your\s*)?(?:details|payment)|update\s*billing)\b/i, label: 'Credential/billing verification lure' },
  { regex: /\b(congratulations|you\s*(?:have\s*)?won|claim\s*(?:your\s*)?(?:prize|reward|gift|refund|airdrop)|free\s*gift)\b/i, label: 'Reward / prize / refund lure' }
];

const BRAND_CLAIMS = [
  { name: 'PayPal', regex: /\bpaypal\b/i, officialDomains: ['paypal.com'] },
  { name: 'Google', regex: /\b(google|gmail)\b/i, officialDomains: ['google.com', 'gmail.com'] },
  { name: 'Microsoft', regex: /\b(microsoft|outlook|office\s*365)\b/i, officialDomains: ['microsoft.com', 'outlook.com', 'live.com'] },
  { name: 'Apple', regex: /\b(apple|icloud)\b/i, officialDomains: ['apple.com', 'icloud.com'] },
  { name: 'Amazon', regex: /\bamazon\b/i, officialDomains: ['amazon.com'] },
  { name: 'Netflix', regex: /\bnetflix\b/i, officialDomains: ['netflix.com'] },
  { name: 'Chase', regex: /\bchase\b/i, officialDomains: ['chase.com'] },
  { name: 'Coinbase', regex: /\bcoinbase\b/i, officialDomains: ['coinbase.com'] },
  { name: 'Binance', regex: /\bbinance\b/i, officialDomains: ['binance.com'] }
];

/**
 * Analyzes pasted message text for social-engineering cues and brand impersonation claims.
 */
export function analyzeMessageContext(messageText, extractedUrls = []) {
  const now = new Date().toISOString();
  if (!messageText || typeof messageText !== 'string' || !messageText.trim()) {
    return { signals: [], riskDelta: 0, claimedBrands: [] };
  }

  const signals = [];
  let riskDelta = 0;

  for (const pat of URGENCY_PATTERNS) {
    const m = messageText.match(pat.regex);
    if (m) {
      signals.push({
        id: `msg_urgency_${signals.length}`,
        signal: pat.label,
        observation: `Message contains urgency/threat phrasing ("${m[0]}").`,
        source: 'Message Context Analyzer',
        timestamp: now,
        severity: 'medium',
        confidence: 'medium',
        limitation: 'Legitimate transactional alerts may also express urgency.'
      });
      riskDelta += 15;
    }
  }

  for (const pat of SENSITIVE_ACTION_PATTERNS) {
    const m = messageText.match(pat.regex);
    if (m) {
      signals.push({
        id: `msg_action_${signals.length}`,
        signal: pat.label,
        observation: `Message prompts for sensitive action or lure ("${m[0]}").`,
        source: 'Message Context Analyzer',
        timestamp: now,
        severity: 'high',
        confidence: 'medium',
        limitation: 'Keyword presence requires destination verification.'
      });
      riskDelta += 20;
    }
  }

  const claimedBrands = [];
  const validHosts = extractedUrls.filter((u) => u.valid && u.hostname).map((u) => u.hostname);

  for (const brand of BRAND_CLAIMS) {
    if (brand.regex.test(messageText)) {
      claimedBrands.push(brand.name);
      const mismatchHost = validHosts.find(
        (h) => !brand.officialDomains.some((off) => h === off || h.endsWith(`.${off}`))
      );
      if (mismatchHost) {
        signals.push({
          id: `brand_mismatch_${brand.name.toLowerCase()}`,
          signal: 'Sender-Destination Brand Mismatch',
          observation: `Message references ${brand.name}, but extracted destination host is "${mismatchHost}".`,
          source: 'Message Context Analyzer',
          timestamp: now,
          severity: 'high',
          confidence: 'high',
          limitation: 'Third-party link shorteners or partner services can occasionally host brand links.'
        });
        riskDelta += 35;
      }
    }
  }

  return {
    signals,
    riskDelta: Math.min(60, riskDelta),
    claimedBrands
  };
}

/**
 * Produces an explainable, evidence-first TapSafe assessment from pasted message text, URL, or QR payload.
 * Never persists raw message text by default; redacts sensitive query parameters/fragments in indicators.
 */
export function analyzeTapSafeSubmission({ text = '', url = '', inputType = 'url', deepScanData = null }) {
  const now = new Date().toISOString();
  const trimmedUrl = typeof url === 'string' ? url.trim() : '';
  const trimmedText = typeof text === 'string' ? text.trim() : '';

  if (!trimmedUrl && !trimmedText) {
    return {
      isValid: false,
      verdict: TAPSAFE_VERDICTS.UNABLE_TO_ASSESS,
      legacyRating: 'SUSPICIOUS',
      score: 50,
      riskScore: 50,
      safetyDisclaimer: SAFETY_LIMITATION_NOTE,
      privacy: { rawMessageRetained: false, thirdPartyShared: false },
      extractedIndicators: [],
      evidence: [
        {
          id: 'missing_input',
          signal: 'Incomplete Submission',
          observation: 'No URL or message text was provided for analysis.',
          source: 'TapSafe Intake',
          timestamp: now,
          severity: 'low',
          confidence: 'high',
          limitation: 'Requires at least one URL or message snippet.'
        }
      ]
    };
  }

  const combinedText = [trimmedUrl, trimmedText].filter(Boolean).join('\n');
  let extracted = extractUrlsFromText(combinedText);

  if (extracted.length === 0 && trimmedUrl) {
    extracted = [{ raw: trimmedUrl, ...validateAndNormalizeUrl(trimmedUrl) }];
  }

  const evidence = [];
  let maxRiskScore = 0;
  let primaryUrlAnalysis = null;
  let primaryTargetUrl = null;
  let hasUnsafeScheme = false;
  let hasBlockedPrivateTarget = false;

  const indicators = extracted.map((item, idx) => {
    if (!item.valid) {
      if (item.rejectedScheme) {
        hasUnsafeScheme = true;
        maxRiskScore = Math.max(maxRiskScore, 90);
        evidence.push({
          id: `unsafe_scheme_${idx}`,
          signal: 'Prohibited URL Scheme',
          observation: `Rejected unsupported scheme "${item.rejectedScheme}:" from automatic inspection.`,
          source: 'TapSafe Intake Normalizer',
          timestamp: now,
          severity: 'high',
          confidence: 'high',
          limitation: 'Non-HTTP(S) schemes cannot be safely opened in web inspection.'
        });
      } else {
        hasBlockedPrivateTarget = true;
        maxRiskScore = Math.max(maxRiskScore, 65);
        evidence.push({
          id: `invalid_target_${idx}`,
          signal: 'Blocked or Malformed Destination',
          observation: item.error || 'Target failed URL or network-safety validation.',
          source: 'TapSafe Intake Normalizer',
          timestamp: now,
          severity: 'high',
          confidence: 'high',
          limitation: 'Private/loopback or malformed targets are blocked by containment policy.'
        });
      }
      return {
        rawPreview: item.raw.slice(0, 120),
        redactedUrl: null,
        hostname: null,
        valid: false,
        rejectedReason: item.error
      };
    }

    const urlResult = analyzeURL(item.normalizedUrl);
    if (!primaryUrlAnalysis || urlResult.riskScore > primaryUrlAnalysis.riskScore) {
      primaryUrlAnalysis = urlResult;
      primaryTargetUrl = item.normalizedUrl;
    }
    maxRiskScore = Math.max(maxRiskScore, urlResult.riskScore || 0);

    for (const w of urlResult.warnings || []) {
      evidence.push({
        id: `url_${idx}_${w.id}`,
        signal: w.title,
        observation: w.desc,
        source: 'TapSafe URL Heuristic & ML Engine',
        timestamp: now,
        severity: w.severity || 'medium',
        confidence: urlResult.mlProbability >= 0.75 ? 'high' : 'medium',
        limitation: 'Lexical and heuristic analysis cannot observe runtime page behavior without remote inspection.'
      });
    }

    if (item.hasUserInfo) {
      maxRiskScore = Math.max(maxRiskScore, 70);
      evidence.push({
        id: `userinfo_${idx}`,
        signal: 'Embedded Credentials in URL',
        observation: 'URL contains embedded userinfo (@) before the destination host, which can mislead users.',
        source: 'TapSafe Intake Normalizer',
        timestamp: now,
        severity: 'high',
        confidence: 'high',
        limitation: 'Userinfo segments are redacted in stored reports.'
      });
    }

    return {
      redactedUrl: item.redactedUrl || redactSensitiveUrl(item.normalizedUrl),
      normalizedUrl: item.normalizedUrl,
      hostname: item.hostname,
      protocol: item.protocol,
      valid: true,
      riskScore: urlResult.riskScore,
      isShortened: Boolean(urlResult.breakdown?.isShortened),
      mlProbability: urlResult.mlProbability
    };
  });

  // Analyze pasted message context if text was supplied
  const msgAnalysis = analyzeMessageContext(trimmedText, extracted);
  evidence.push(...msgAnalysis.signals);
  if (msgAnalysis.riskDelta > 0) {
    maxRiskScore = Math.min(100, maxRiskScore + Math.round(msgAnalysis.riskDelta * 0.6));
  }

  // Incorporate verified server-side deep-scan / redirect telemetry if available
  if (deepScanData) {
    if (deepScanData.dns && !deepScanData.dns.active) {
      maxRiskScore = Math.min(100, maxRiskScore + 25);
      evidence.push({
        id: 'dns_inactive',
        signal: 'No Active DNS Records',
        observation: `Host "${deepScanData.hostname}" did not resolve to active public DNS records.`,
        source: 'Connection-Time DNS Check',
        timestamp: now,
        severity: 'medium',
        confidence: 'high',
        limitation: 'Temporary network failures or offline hosts may also fail DNS resolution.'
      });
    }
    if (deepScanData.ssl && deepScanData.ssl.hasCert === false && deepScanData.ssl.error) {
      maxRiskScore = Math.min(100, maxRiskScore + 20);
      evidence.push({
        id: 'ssl_unavailable',
        signal: 'TLS Certificate Verification Failed',
        observation: deepScanData.ssl.error,
        source: 'TLS Handshake Probe',
        timestamp: now,
        severity: 'medium',
        confidence: 'medium',
        limitation: 'Does not prove malicious intent on HTTP-only or misconfigured servers.'
      });
    }
    if (deepScanData.page?.hasPasswordInput) {
      maxRiskScore = Math.min(100, maxRiskScore + 25);
      evidence.push({
        id: 'page_password_input',
        signal: 'Password Input Detected',
        observation: 'Observed HTML contains a password input field. Verify domain legitimacy before submitting credentials.',
        source: 'Static HTML Probe',
        timestamp: now,
        severity: 'high',
        confidence: 'high',
        limitation: 'Legitimate login portals also use password fields.'
      });
    }
    if (deepScanData.page?.hasExternalForm) {
      maxRiskScore = Math.min(100, maxRiskScore + 30);
      evidence.push({
        id: 'page_external_form',
        signal: 'Cross-Origin Form Action',
        observation: 'Observed form submits to an external origin different from the page URL.',
        source: 'Static HTML Probe',
        timestamp: now,
        severity: 'high',
        confidence: 'high',
        limitation: 'Some legitimate SSO/checkout providers submit across domains.'
      });
    }
    if (Array.isArray(deepScanData.redirectChain) && deepScanData.redirectChain.length > 1) {
      const hops = deepScanData.redirectChain.map((h) => h.hostname).filter(Boolean);
      const uniqueHosts = new Set(hops);
      if (uniqueHosts.size > 1) {
        maxRiskScore = Math.min(100, maxRiskScore + 15);
        evidence.push({
          id: 'redirect_cross_host',
          signal: 'Multi-Hop Cross-Domain Redirect',
          observation: `Observed ${deepScanData.redirectChain.length} redirect hops across hosts (${Array.from(uniqueHosts).join(' -> ')}).`,
          source: 'Hop-by-Hop Redirect Inspector',
          timestamp: now,
          severity: 'medium',
          confidence: 'high',
          limitation: 'Link shorteners and tracking links also perform cross-domain redirects.'
        });
      }
    }
  }

  let verdict = TAPSAFE_VERDICTS.NO_KNOWN_INDICATORS;
  let legacyRating = 'SAFE';

  if (extracted.length === 0 && msgAnalysis.signals.length === 0) {
    verdict = TAPSAFE_VERDICTS.UNABLE_TO_ASSESS;
    legacyRating = 'SUSPICIOUS';
    evidence.push({
      id: 'no_url_found',
      signal: 'No Inspectable URL Found',
      observation: 'No URL could be extracted from the submitted message text.',
      source: 'TapSafe Intake Normalizer',
      timestamp: now,
      severity: 'low',
      confidence: 'high',
      limitation: 'Submit a direct link or an image containing a readable URL/QR code.'
    });
  } else if (hasUnsafeScheme || maxRiskScore >= 85) {
    verdict = TAPSAFE_VERDICTS.KNOWN_MALICIOUS;
    legacyRating = 'DANGEROUS';
  } else if (maxRiskScore >= 60) {
    verdict = TAPSAFE_VERDICTS.HIGH_RISK;
    legacyRating = 'DANGEROUS';
  } else if (maxRiskScore >= 25 || hasBlockedPrivateTarget || evidence.length > 0) {
    verdict = TAPSAFE_VERDICTS.SUSPICIOUS;
    legacyRating = 'SUSPICIOUS';
  }

  if (evidence.length === 0) {
    evidence.push({
      id: 'no_known_indicators',
      signal: 'No Known Risk Indicators Triggered',
      observation: 'Lexical, brand-impersonation, and message-context checks found no known phishing indicators.',
      source: 'TapSafe Evidence Engine',
      timestamp: now,
      severity: 'info',
      confidence: 'medium',
      limitation: SAFETY_LIMITATION_NOTE
    });
  }

  return {
    isValid: true,
    inputType,
    url: primaryTargetUrl || trimmedUrl || '(message-only submission)',
    redactedUrl: primaryTargetUrl ? redactSensitiveUrl(primaryTargetUrl) : null,
    domain: primaryUrlAnalysis?.domain || indicators.find((i) => i.hostname)?.hostname || '',
    verdict,
    legacyRating,
    rating: legacyRating,
    riskScore: maxRiskScore,
    score: Math.max(0, 100 - maxRiskScore),
    mlProbability: primaryUrlAnalysis?.mlProbability ?? null,
    warnings: primaryUrlAnalysis?.warnings || [],
    safeIndicators: primaryUrlAnalysis?.safeIndicators || [],
    features: primaryUrlAnalysis?.features || null,
    breakdown: primaryUrlAnalysis?.breakdown || null,
    extractedIndicators: indicators,
    messageContext: {
      analyzed: Boolean(trimmedText),
      claimedBrands: msgAnalysis.claimedBrands,
      signalsCount: msgAnalysis.signals.length
    },
    evidence,
    safetyDisclaimer: SAFETY_LIMITATION_NOTE,
    privacy: {
      rawMessageRetained: false,
      thirdPartyShared: false,
      redactedQueryParameters: true
    }
  };
}
