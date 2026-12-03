# TapSafe — Web-Based Phishing Investigation & Containment Platform

TapSafe is a web-only phishing investigation and remote containment platform adapted from AV-SAFE. Users submit suspicious messages, URLs, or QR codes for evidence-based risk analysis, then inspect destinations inside a disposable remote browser worker that enforces egress containment and blocks sensitive actions.

## Directory Structure

```text
AV-SAFE-main/
├── web-app/        # Next.js 16 (App Router) + React 19 web dashboard & API routes
├── backend/        # URL validation/SSRF protection, TapSafe risk engine, synthetic lab fixtures, disposable sandbox worker
├── ml-service/     # Offline ML training & feature pipeline
├── docs/           # Architecture, API, ML, and security documentation
└── testing/        # Automated Node.js unit, containment, and integration suites
```

## Key Capabilities

- **Web Intake & Normalization:** Accepts URLs, pasted suspicious messages (extracting links and flagging social-engineering/brand-mismatch signals), and QR codes. Rejects dangerous non-HTTP(S) schemes (`javascript:`, `file:`, `data:`, `intent:`) and redacts sensitive query parameters/fragments.
- **Evidence-Based Risk Engine:** Produces transparent verdicts (`Known malicious`, `High risk`, `Suspicious`, `No known indicators`, `Unable to assess`) with supporting evidence and explicit limitations (`No known indicators` is never presented as a safety guarantee).
- **Connection-Time SSRF & Redirect Enforcement:** `/api/analyze` pins connection-time DNS lookups (`safeDnsLookup`) and validates every redirect hop against private, loopback, link-local, metadata, and reserved IPv4/IPv6 ranges.
- **Disposable Browser Sandbox (Local Synthetic Lab POC):** Spawns a fresh ephemeral headless Chromium/Edge worker per session via CDP (`backend/services/sandboxWorker.js`), renders real PNG screenshots, blocks form submissions, downloads, popups, clipboard, device permissions, and unauthorized egress, and destroys the temporary profile on close/timeout.

## Running Locally

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
```

Visit `http://localhost:3000` or `http://localhost:3000/system`.
