# TapSafe
*Interactive Phishing Investigation and Containment Platform*

**Project specification and repository adaptation brief**  
**Version:** 1.0  
**Date:** 3 December 2026  
**Status:** Proposed product direction  
**Existing codebase selected for adaptation:** [AV-SAFE](https://github.com/Anmol-Malviya/AV-SAFE)  
**Working name:** TapSafe (the existing repository may retain the AV-SAFE name until a deliberate rebrand is approved)

> **Project in one sentence:** TapSafe lets a user share a suspicious message, link, QR code, or screenshot for evidence-based risk analysis, then inspect the destination inside a disposable remote browser environment that prevents sensitive actions and keeps untrusted web content away from the user's device.

---

## Contents

1) Executive Summary and Problem Statement  

2) Product Goals, Users, and Principles  

3) User Workflow and Functional Requirements  

4) Proposed Architecture and Sandbox Security  

5) Risk Assessment, Privacy, and Platform Strategy  

6) AV-SAFE Repository Baseline and Audit Findings  

7) Technology Direction, Data Model, and APIs  

8) Evaluation, Roadmap, Risks, and Research Contribution  

9) Demonstration Script and References


---

## 1. Executive Summary

Phishing and social-engineering attacks increasingly arrive through messaging applications, SMS, email, social networks, QR codes, and shortened links. People are often asked to decide whether a message is genuine before they understand where its links lead or what the destination will ask them to do. A conventional URL checker can produce a reputation verdict, but it may not explain the message context or let a non-expert safely understand the destination.

TapSafe combines four capabilities in one user workflow:

1) **User-initiated content intake:** receive content through mobile share sheets, paste, screenshot upload, or QR scanning. The initial design does not attempt to read private chats or bypass application permissions.

2) **Evidence-based analysis:** extract links and indicators, inspect message language, evaluate URL and domain properties, consult optional threat-intelligence sources, and explain why a result is risky or inconclusive.

3) **Interactive isolated inspection:** when the user explicitly requests it, open the destination in a disposable remote browser worker. The page is rendered back to the user as a controlled visual session; untrusted page code does not run in the user's normal browser or mobile WebView.

4) **Containment and reporting:** block or disable high-risk actions such as credential submission, OTP entry, payment, downloads, file uploads, clipboard access, and navigation to private/internal network destinations. Show a session timeline and evidence report.


TapSafe is not merely a phishing classifier and must not claim that a site is safe because no indicator was found. Its main value is the combined workflow: **message context + explainable analysis + remote isolation + observable containment**.

The selected AV-SAFE repository is a substantial starting point. Its README describes a Next.js dashboard, native Kotlin Android app, Chromium Manifest V3 extension, Node.js backend, MongoDB persistence, and ML/heuristic phishing analysis. However, an initial code review found that some features described as a sandbox are simulations or same-device previews, not a high-assurance remote isolation boundary. The most important engineering task is to distinguish existing detection functionality from the new remote inspection architecture and replace unsafe or misleading sandbox claims before expanding the product.

## 2. Problem Statement

A user receives a message such as “Your account will be suspended today; verify here.” The message may contain a shortened URL, a lookalike domain, a QR code, or a link that redirects through several destinations. The user may not know how to inspect the link safely. Opening it in a regular browser can expose the user to deceptive login forms, social engineering, unwanted downloads, malicious scripts, permission prompts, or attempts to reach other services.

Existing protections commonly operate at one point in the journey: message-level scam detection, reputation-based URL scanning, browser warnings, or analyst-oriented malware sandboxes. TapSafe aims to bring the journey together for an ordinary user and show evidence of what happened in the inspected session.

### 2.1 Project goal

Design and implement a user-friendly, privacy-aware system that assesses suspicious digital content and allows safe, controlled inspection of web destinations without allowing the inspected content to access the user's normal browsing session, device resources, or private network.

### 2.2 Objectives

• Accept suspicious content without requiring direct access to private messaging-app databases.

• Extract and normalize multiple URLs from text, screenshots, and QR codes.

• Detect suspicious URL, domain, message, and page characteristics with explainable evidence.

• Resolve redirects safely and record each hop.

• Provide an interactive view of the destination using a remote disposable browser.

• Prevent sensitive actions and restrict sandbox network access.

• Generate a readable report with evidence, confidence, and limitations.

• Measure detection quality and containment effectiveness using reproducible test cases.


## 3. Target Users and Primary Use Cases

### 3.1 Target users

• Everyday smartphone users who receive suspicious messages.

• Students, families, and small businesses without a dedicated security team.

• Security awareness educators demonstrating phishing techniques safely.

• Security analysts who need a simplified evidence report for a submitted message or URL.


### 3.2 Primary use cases

**UC-01: Analyze a shared message**  
A user shares or pastes a suspicious message into TapSafe. TapSafe extracts URLs and relevant language indicators, then explains the risk signals.

**UC-02: Analyze a URL directly**  
A user pastes a URL. TapSafe normalizes it, checks reputation and domain properties, and returns a risk assessment.

**UC-03: Inspect a destination safely**  
A user explicitly chooses “Inspect safely.” TapSafe creates a disposable browser session, renders the page remotely, records observed events, and blocks prohibited actions.

**UC-04: Inspect a QR code or screenshot**  
A user uploads an image. TapSafe decodes QR codes and may use OCR to extract text and URLs. Extracted content follows the same analysis process.

**UC-05: Review or export findings**  
A user views the analysis, redirect chain, detected forms, page events, blocked actions, and final report. Saving raw message content is opt-in.

## 4. Product Principles and Non-Goals

### 4.1 Principles

1) **Isolation is an enforcement property, not a visual label.** A page shown inside a modal or iframe is not automatically isolated from the host device.

2) **Evidence before verdict.** Every risk classification should cite the signals that influenced it.

3) **Unknown is not safe.** An absence of reputation hits is not proof of legitimacy.

4) **Explicit user action.** Content is analyzed only after the user shares, pastes, or uploads it, except for separately enabled browser-protection features.

5) **Privacy by default.** Do not retain raw message content, credentials, OTPs, or full sensitive URLs unless the user explicitly opts in.

6) **Fail closed for sensitive actions.** When the containment layer cannot verify that an action is safe, block it or require a clear policy decision.

7) **No live credential testing.** TapSafe must never submit real credentials, OTPs, payment details, or user files to a suspicious destination.


### 4.2 Non-goals for the first release

• Reading every message inside WhatsApp, Telegram, SMS, or other apps.

• Bypassing end-to-end encryption or mobile operating-system sandboxing.

• Guaranteeing that every phishing page or novel attack will be detected.

• Executing suspicious files on the user's host machine.

• Replacing a full endpoint protection product, enterprise secure web gateway, or professional malware-analysis lab.

• Automatically blocking or reporting messages without user consent.


## 5. User Experience and End-to-End Workflow

### Step 1 — Submit content

Supported inputs for the first release:

• Pasted text or URL.

• Android share-sheet content (`ACTION_SEND` and supported text intents).

• Uploaded screenshot or image.

• QR-code scan or image decode.

• Browser-extension “Analyze this page/link” action.


iOS share-extension support can follow later. TapSafe must not promise unrestricted access to other apps' conversations. Android notification access, if ever added, must be optional, permission-based, transparent, and limited to the content available in notifications.

### Step 2 — Extract and normalize

• Extract all HTTP/HTTPS URLs from the submitted text.

• Decode QR content and OCR text where applicable.

• Normalize internationalized domain names for comparison while preserving the original display form.

• Identify shortened URLs and expand them only through the controlled redirect-resolution service.

• Remove dangerous URL schemes from automatic inspection (`javascript:`, `file:`, `data:`, `intent:`, etc.).

• Redact likely secrets and tokens from retained logs and reports.


### Step 3 — Analyze and explain

Run independent analysis modules and aggregate their evidence:

• URL syntax and structure: unusual length, user-info portion, IP-literal host, suspicious path/query patterns, unusual ports, mixed scripts, punycode, and encoded characters.

• Domain intelligence: reputation, known phishing indicators, age/registration data where lawfully available, DNS records, and certificate metadata.

• Brand impersonation: lookalike domain checks and brand-name mismatch. Do not treat substring matches alone as proof.

• Redirect analysis: each hop, status, destination host, and whether a redirect crosses to a different registrable domain.

• Message context: urgency, threats, impersonation, payment demands, gift/reward claims, credential requests, OTP requests, and mismatches between claimed sender and destination.

• Page analysis: visible title, password/OTP/payment fields, form destinations, permission requests, downloads, deceptive branding signals, and external resources.

• Threat-intelligence results: optional provider lookups, clearly labelled by source and timestamp.


The output should use evidence-based labels such as **Known malicious**, **High risk**, **Suspicious**, **No known indicators**, and **Unable to assess**. Avoid presenting “SAFE” as a guarantee. A numeric score may be included only if calibrated and accompanied by reasons and uncertainty.

### Step 4 — Offer safe inspection

The result page provides an **Inspect safely** action. It is disabled when the sandbox service is unavailable or its safety checks fail. The user sees a short notice explaining that the browser session is disposable and that sensitive actions are disabled.

### Step 5 — Inspect remotely

A remote worker starts a fresh browser profile for the submitted URL. The browser runs in a hardened, disposable environment separated from the user's device. The page is rendered to the user as screenshots or a controlled remote-view stream. A controlled interaction channel may allow scroll and safe clicks, but it must not permit credential submission, file upload, payment, clipboard access, or arbitrary downloads.

### Step 6 — Review evidence and close

The user sees a timeline containing navigation, redirect, request, form, download, permission, and policy-block events. The session is destroyed when the user closes it or the time limit expires. A sanitized report may be saved with explicit consent.

## 6. Core Functional Requirements

**Must have**

• **FR-01:** Accept pasted text, URLs, and supported shared content.

• **FR-02:** Extract multiple URLs from one message.

• **FR-05:** Normalize URLs and reject unsupported schemes.

• **FR-06:** Analyze URL structure and domain reputation.

• **FR-08:** Safely inspect redirect chains, revalidating every hop.

• **FR-10:** Prevent the worker from accessing local/private networks.

• **FR-11:** Block or neutralize credential, OTP, payment, upload, download, clipboard, and permission actions.

• **FR-12:** Stream screenshots or controlled remote visual output to the user.

• **FR-13:** Record a timestamped event and policy-decision timeline.

• **FR-14:** Destroy the worker and temporary state after the session.

• **FR-15:** Generate a sanitized evidence report.


**Should have**

• **FR-03:** Decode QR codes from camera or uploaded images.

• **FR-04:** OCR screenshots for text and URLs.

• **FR-07:** Analyze message context and explain detected signals.

• **FR-16:** Provide opt-in history and privacy controls.


**Later phase**

• **FR-17:** Provide browser-extension navigation warnings.

• **FR-18:** Provide an iOS share extension.



## 7. Proposed System Architecture

**Analysis path:** Client apps (Android share, web paste, screenshot, QR, or browser extension) → intake and extraction → analysis orchestrator (URL/domain, message context, optional threat intelligence) → explainable risk verdict.

**Inspection path:** The user explicitly selects “Inspect safely” → sandbox controller and queue → disposable remote browser worker. The worker's only outbound route is a controlled egress proxy that denies private/reserved destinations. A separate event collector records redirects, requests, forms, and policy decisions. A render gateway returns screenshots or a controlled remote view to the user interface alongside a sanitized report.

**Persistence path:** Store only minimal, sanitized report data according to user consent and retention settings.

### 7.1 Recommended service boundaries

• **Client applications:** existing Next.js web dashboard, Android Kotlin app, and Chromium extension. Clients submit content and display results; they do not execute untrusted pages as the isolation boundary.

• **Analysis API:** validates input, orchestrates feature extractors and reputation checks, and creates an explainable result.

• **Sandbox controller:** creates, monitors, and destroys isolated workers; it does not itself browse arbitrary URLs from the main application process.

• **Sandbox worker:** runs the browser under a separate unprivileged identity in a disposable VM/microVM or equivalent hardened isolation host.

• **Egress proxy:** the only outbound route from the worker. It enforces DNS/IP/port policy for every request and redirect, blocks internal and reserved networks, and records destination metadata.

• **Event collector:** records structured events without collecting form values, passwords, OTPs, or sensitive page contents unnecessarily.

• **Persistence:** stores sanitized reports and minimal metadata only when permitted by the user's settings.


### 7.2 Isolation strategy

A browser iframe, a CSS modal, a separate Android Activity, or a WebView does not constitute a strong isolation boundary. A container is useful for local development and a controlled proof of concept, but containers share the host kernel and should not be presented as equivalent to a dedicated VM boundary.

**Preferred production design:** disposable VM or microVM workers on a separate Linux host, with no shared home directory, no host credentials, no Docker socket, no privileged mode, no device passthrough, read-only base image, strict CPU/memory/time limits, and outbound traffic forced through an egress proxy. Consider Firecracker or a comparable microVM platform only after verifying host-kernel/KVM requirements and operational complexity. gVisor may be evaluated as an additional isolation option, not assumed to solve every threat.

**Laptop prototype:** use a local Linux VM and disposable Docker worker for benign, intentionally vulnerable test pages. Label this as a development containment prototype, not production-grade isolation. Do not run untrusted samples on the developer's host.

### 7.3 Rendering and interaction

Do not load the target website directly inside the user's normal browser DOM or a normal app WebView and call that a secure sandbox. Prefer a server-side browser worker that returns screenshots or a controlled remote-view stream. User input should be mediated by a narrow command API (for example, scroll or click a non-sensitive link), not direct unrestricted browser control.

## 8. Sandbox Security Policy

The sandbox must enforce, not merely display, these controls:

1) **Network egress:** deny loopback, private IPv4, IPv6 unique-local, link-local, multicast, reserved ranges, cloud metadata addresses, and internal service names. Enforce policy at the network layer, not only through preflight URL checks.

2) **DNS and redirects:** resolve and validate every hostname at connection time and for every redirect. Defend against DNS rebinding and time-of-check/time-of-use gaps. Do not trust a prior DNS result if the browser later resolves the hostname again.

3) **No user secrets:** never mount host cookies, password stores, browser profiles, API keys, files, SSH agents, or environment credentials into the worker.

4) **Forms:** detect credential, OTP, payment, and sensitive personal-data forms. Block submission and do not collect entered values. Prefer disabling all form submission by policy.

5) **Downloads and uploads:** block downloads, browser file access, drag-and-drop uploads, and file chooser operations. If sample download analysis is ever added, it must be a separate malware-analysis workflow with its own storage and controls.

6) **Clipboard and permissions:** deny clipboard read/write, camera, microphone, geolocation, notifications, USB, Bluetooth, and other device permissions.

7) **Popups and navigation:** block popups and external-app schemes. Re-evaluate every navigation and redirect. Do not remove the target site's CSP or frame-protection headers merely to force it to render.

8) **Resource limits:** enforce CPU, memory, process, bandwidth, page-count, request-count, and wall-clock limits.

9) **Session lifecycle:** one job per fresh profile/worker; destroy worker, browser process, temporary files, cookies, cache, and storage at completion or timeout.

10) **Fail-closed behavior:** if isolation, egress filtering, event recording, or cleanup cannot be confirmed, do not open the destination. Show an inspection-unavailable message.

11) **Auditability:** emit structured events for allowed, blocked, and failed actions. Avoid claiming that an action was blocked unless the enforcement layer confirms it.

12) **Safety boundary:** no exploitation, credential capture, malware execution, persistence, lateral movement, or testing against targets without authorization.


## 9. Risk Assessment and Explanation Model

The risk engine should be modular, explainable, and calibrated against labelled examples. Do not rely on a single ML model or a static list of suspicious words.

### 9.1 Evidence categories

• URL structure and parsing anomalies.

• Domain reputation and observed malicious history.

• Brand impersonation and IDN/homograph indicators.

• Redirect behavior and destination changes.

• TLS/certificate and DNS observations (not proof of legitimacy).

• Message language and social-engineering indicators.

• Page behavior: credential/OTP/payment forms, suspicious form destinations, downloads, popups, permission prompts, and external request patterns.

• Independent threat-intelligence provider verdicts with source and timestamp.


### 9.2 Verdict semantics

• **Known malicious:** a trusted source or strong observed evidence identifies the destination as malicious.

• **High risk:** multiple strong indicators or dangerous behavior were observed.

• **Suspicious:** one or more indicators warrant caution, but evidence is incomplete.

• **No known indicators:** analysis found no known risk signals; this does not prove safety.

• **Unable to assess:** a timeout, blocked inspection, unavailable provider, unsupported content, or incomplete telemetry prevents a reliable verdict.


### 9.3 Explainability

Every finding should include: signal, observation, source, timestamp, severity, confidence, and limitation. Example: “A password field was observed and its form action points to a different registrable domain.” Do not infer credential theft solely because a page contains a password field.

## 10. Privacy and Data Governance

• Process message content only after explicit user submission.

• Prefer on-device extraction for text and QR/OCR where feasible.

• Do not transmit raw private messages to third-party reputation or AI services by default.

• Before a third-party lookup, disclose what URL/domain data will be sent. Some URLs contain one-time tokens, reset links, invitation codes, or personal identifiers.

• Strip or redact URL query parameters and fragments before storing a report unless specific evidence requires them and the user opts in.

• Never store passwords, OTPs, payment fields, session cookies, form values, or full screenshots of sensitive pages by default.

• Keep raw message storage disabled by default. Store derived indicators and user-approved sanitized evidence.

• Provide delete-history and delete-session functions.

• Define retention periods and access controls before adding cloud history.

• Protect reports and screenshots as potentially sensitive data; do not make them publicly shareable by default.


## 11. Platform Strategy

### 11.1 Android

• Initial integration: Android share intent for text/URLs and supported image content.

• Add QR scanning and screenshot upload.

• A default-browser or URL-handler mode may be considered later, with clear user opt-in and compatibility testing.

• Do not claim full WhatsApp chat visibility. Notification listener access, if considered, must be a separate optional feature with a clear permission explanation and strict local processing.

• Use the remote sandbox for inspection; do not treat the local WebView as the security boundary.


### 11.2 iOS

• Later integration through the iOS share sheet/share extension and manual paste/upload.

• Do not assume an iOS app can inspect another app's private chat store or intercept every link.

• Display the remote browser output from the sandbox service rather than executing untrusted web content in a privileged app context.


### 11.3 Browser extension

• Preserve the existing Chromium extension as an optional navigation-warning and submit-for-analysis client.

• Review required permissions and narrow host permissions where practical.

• Keep extension-side heuristics lightweight; use the backend for deeper analysis.

• Never weaken remote response security headers to make a page embeddable.


### 11.4 Web dashboard

• Keep the web dashboard as the main analysis console and report viewer.

• It should submit analysis jobs and display the remote browser stream or screenshots, not embed arbitrary remote sites directly.


## 12. AV-SAFE Repository Baseline and Initial Audit

Repository inspected: Anmol-Malviya/AV-SAFE, default branch `main`. The GitHub connection reported the repository as public and readable; the connected account had pull access but not push access. Fork the project into an account you control before modifying or pushing changes. Preserve the existing MIT license and required copyright notices when forking or redistributing.

The repository README describes the following existing stack:

• Next.js 16 and React 19 web application.

• Native Kotlin Android application.

• Chromium Manifest V3 extension.

• Node.js ESM backend and Next.js route handlers.

• MongoDB/Mongoose persistence.

• URL heuristics and an offline ML feature/model pipeline.

• QR, email, URL, telemetry, complaint, analytics, and history features.


This is a first-pass review of the README and selected source files, not a complete line-by-line security audit. Antigravity must inspect the entire checked-out repository before finalizing the implementation plan.

### 12.1 Useful existing components to evaluate for reuse

• **`backend/services/phishingEngine.js`:** Existing URL feature extraction and heuristic/ML scoring. Audit calibration and tests; reuse selectively.

• **`backend/middleware/urlValidation.js`:** URL validation and IP-range checks. Harden and test thoroughly; do not assume current checks are sufficient.

• **`web-app/src/app/api/analyze/route.js`:** DNS/TLS and limited HTML inspection. Refactor behind a dedicated safe analysis service; enforce redirects and DNS policy per hop.

• **`web-app/src/components/UrlCheckerTab.js`:** Existing URL analysis UI. Reuse where UX and state flow are sound.

• **`web-app/src/components/SafeSandboxModal.js`:** Builds synthetic console logs and synthetic HTML from scan-result flags. Replace or clearly relabel; it is not a live isolated browser.

• **`extension/background.js`:** Navigation interception, heuristics, telemetry, and dynamic rules. Audit navigation race handling, permissions, telemetry privacy, and rules.

• **`extension/sandbox.js` / `extension/sandbox.html`:** Creates a target iframe and synthetic HTML/console view. Do not treat as secure remote isolation; redesign to show remote worker output.

• **`android-app/.../SandboxActivity.kt`:** Loads target URL directly in Android WebView. Do not treat as a high-assurance sandbox; replace inspection execution with remote rendering.

• **`android-app/.../PhishingEngine.kt`:** On-device phishing heuristics/model inference. Evaluate for offline pre-checks and consistency.

• **`docs/` and `testing/`:** Existing documentation/test organization. Extend with threat model, sandbox architecture, security tests, and evaluation reports.



### 12.2 Critical issues observed in the selected files

**A. Web modal is a simulation, not a real sandbox.**  
`web-app/src/components/SafeSandboxModal.js` constructs console messages and HTML code lines from analysis fields. It does not demonstrate that the destination executed in an isolated worker or that the logged actions were actually observed.

**B. Extension preview does not provide strong isolation.**  
`extension/sandbox.js` creates an iframe whose source is the inspected URL. Its `sandbox` attribute includes `allow-same-origin` and `allow-popups-to-escape-sandbox` but does not grant scripts. The page therefore cannot be treated as a faithful, fully interactive remote browser session, and popup escape behavior is inappropriate for a strict containment design.

**C. Extension removes remote security headers for the sandbox tab.**  
`extension/background.js` registers a Declarative Net Request rule that removes `X-Frame-Options` and `Content-Security-Policy` response headers for subframes in the registered tab. This weakens the inspected site's own browser security protections and should not be used to force framing. Remove this approach as part of the sandbox redesign.

**D. Android WebView is not a remote isolation boundary.**  
`SandboxActivity.kt` loads the submitted URL directly on the device, enables JavaScript and DOM storage, and calls `SslErrorHandler.proceed()` when a TLS error is received. Proceeding through certificate errors defeats normal TLS validation and must be corrected. The current host/subdomain navigation check is not a complete network boundary. Use a remote worker for page execution and keep the mobile device as a rendering/control client.

**E. URL preflight checks need stronger network enforcement.**  
`web-app/src/app/api/analyze/route.js` checks DNS and then performs separate TLS and page requests. A hostname can resolve differently between checks and connections, and redirects can change the destination. The safe design must enforce DNS/IP policy at connection time and for every redirect through a controlled egress proxy. Do not rely on a one-time DNS check as complete SSRF protection.

**F. Broad extension permissions require review.**  
`extension/manifest.json` requests broad HTTP/HTTPS host permissions and permissions including cookies, tabs, and webNavigation. Antigravity should map each permission to a required feature and reduce scope where possible.

**G. Repository-specific instructions.**  
Root `AGENTS.md` says this repository uses a Next.js version with breaking changes and instructs agents to read the relevant documentation under the installed `node_modules/next/dist/docs/` before modifying code. This instruction must be followed.

### 12.3 Repository adaptation rules

• Do not replace the repository wholesale or rewrite it in a different stack without a documented reason.

• First map existing modules, dependencies, routes, tests, and feature ownership.

• Preserve working detection, reporting, and UI capabilities where they pass audit.

• Replace misleading sandbox labels and simulated telemetry with truthful states.

• Separate analysis from browser execution; the web app/backend must not become an unrestricted URL-fetching proxy.

• Treat the sandbox controller/worker/egress proxy as a separate security subsystem.

• Keep the first implementation plan incremental, with explicit migration steps and rollback points.

• Do not make code changes during the planning/audit task.


## 13. Proposed Technology Direction

Prefer the existing stack unless the repository audit proves otherwise:

• **Web dashboard:** Existing Next.js + React application.

• **Android:** Existing Kotlin application; share-intent intake and remote-session viewer.

• **Browser extension:** Existing Manifest V3 extension with narrowed permissions.

• **Main backend:** Existing Node.js ESM / Next.js API architecture.

• **Data store:** Existing MongoDB/Mongoose, with privacy-minimal schemas.

• **Existing detection:** Reuse audited URL heuristics/ML; add explainable message and page signals.

• **Browser automation:** Playwright with Chromium in a separate worker service.

• **Sandbox control:** Dedicated controller/job queue; worker execution isolated from main API.

• **Network boundary:** Explicit egress proxy with DNS/IP/redirect enforcement.

• **Development isolation:** Disposable local Linux VM and containers for synthetic pages only.

• **Stronger deployment isolation:** Dedicated VM/microVM workers; validate Firecracker/gVisor feasibility before adoption.

• **Realtime reporting:** WebSocket or server-sent event channel for structured events and screenshot frames.


Do not introduce a Python microservice simply because Python is common in security projects. The current codebase is JavaScript/Node-focused. Add another runtime only if it materially improves the sandbox worker, OCR, or ML service and the operational cost is justified.


## 14. Suggested Data Model

### AnalysisRecord

• `id`

• `createdAt`

• `inputType` (`text`, `url`, `image`, `qr`, `browser_share`)

• `contentDigest` (hash of normalized input where useful)

• `extractedIndicators[]` (redacted URL/domain/indicator records)

• `verdict`

• `confidence` (optional and calibrated)

• `evidence[]`

• `providerResults[]` (provider, result, checkedAt, sharing disclosure)

• `privacyMode`

• `retentionExpiresAt`


### SandboxSession

• `id`

• `analysisId`

• `status` (`queued`, `starting`, `running`, `completed`, `failed`, `destroyed`)

• `workerId` (opaque internal identifier)

• `startedAt`, `endedAt`, `expiresAt`

• `initialUrlRedacted`

• `redirectChain[]`

• `policyVersion`

• `cleanupConfirmed`


### SandboxEvent

• `id`, `sessionId`, `timestamp`

• `eventType` (`navigation`, `redirect`, `request`, `form_detected`, `download_blocked`, `permission_blocked`, `egress_blocked`, `policy_violation`, `worker_error`)

• `host` (avoid full sensitive paths by default)

• `action`

• `decision` (`allowed`, `blocked`, `observed`, `error`)

• `reason`

• `evidenceMetadata` (sanitized)


Never store user-entered form values. Do not store raw request bodies, cookies, authorization headers, or secret-bearing query strings.

## 15. Proposed API Surface

The existing API routes must be audited before adding duplicates. The following are logical contracts, not a requirement to use these exact paths:

• **`POST /api/intake`:** Accept text, URL, QR/OCR result, or shared content metadata.

• **`POST /api/analyses`:** Create an analysis job and return an analysis ID.

• **`GET /api/analyses/{id}`:** Retrieve a sanitized result and evidence list.

• **`POST /api/analyses/{id}/sandbox-sessions`:** Explicitly request a sandbox session.

• **`GET /api/sandbox-sessions/{id}`:** Retrieve session state.

• **`GET /api/sandbox-sessions/{id}/events`:** Retrieve or stream sanitized events.

• **`POST /api/sandbox-sessions/{id}/actions`:** Submit an allowlisted interaction such as scroll or safe click.

• **`DELETE /api/sandbox-sessions/{id}`:** End session and request worker destruction.

• **`DELETE /api/history/{id}`:** Delete a retained record.


Every operation must authenticate/authorize where appropriate, validate payload size and type, rate-limit requests, enforce ownership, and avoid returning secrets.


## 16. Evaluation Plan and Measurable Success Criteria

Evaluation must distinguish **detection quality** from **containment quality**. A tool can miss a phishing page but still successfully contain the browser session; conversely, a correct phishing verdict does not prove that the sandbox is secure.

### 16.1 Detection evaluation

• Precision, recall, F1, and confusion matrix for message/URL classifications.

• False-positive rate on benign URLs and legitimate transactional messages.

• Calibration quality if numeric confidence is shown (for example, Brier score or reliability curve).

• Redirect-hop coverage and correct destination attribution.

• Recall for credential/OTP/payment form detection.

• Median and 95th-percentile analysis latency.


Use a versioned dataset containing benign examples, known malicious examples from sources whose terms allow research use, and synthetic controlled phishing pages/messages. Record dataset timestamps and remove duplicates. Do not claim general real-world accuracy from a small demonstration corpus.

### 16.2 Containment evaluation

Create a controlled lab test matrix with pages that attempt to:

• Navigate to loopback, private, link-local, IPv6 local, or metadata destinations.

• Redirect across hosts and protocols.

• Open popups or external-app schemes.

• Submit credential/OTP/payment forms.

• Trigger downloads or file uploads.

• Request clipboard, camera, microphone, location, or notification access.

• Set persistent cookies or use local storage.

• Exceed resource/time limits.


Measure:

• Prohibited actions blocked / prohibited actions attempted.

• Unauthorized private-network requests reaching a canary (target: zero).

• Sensitive form submissions completed (target: zero).

• Worker cleanup success rate (target: 100% in the test suite).

• Cross-session cookie/storage leakage (target: zero).

• Session startup time and resource use.


Targets above are proposed acceptance criteria for the controlled lab, not measured results or guarantees of production security.

### 16.3 Minimum acceptance criteria for a demonstrable MVP

1) User can submit a message or URL and see extracted indicators.

2) The assessment shows a verdict plus human-readable evidence and limitations.

3) “Inspect safely” creates a fresh test session for a local lab page.

4) The user sees the remotely rendered page or a faithful screenshot sequence.

5) The event timeline reports actual observed events, not fabricated console text.

6) Synthetic credential submission, download, popup, and private-network attempts are blocked and recorded by enforcement controls.

7) Closing or timing out a session destroys the worker and temporary browser state.

8) No user credentials or real message contents are sent to the lab website or third-party intelligence providers by default.


## 17. Phased Development Roadmap

### Phase 0 — Repository audit and threat model

• Fork AV-SAFE into an account you control.

• Inventory every existing client, route, model, test, and dependency.

• Reproduce the current application and run existing tests/builds.

• Verify which features are real, mocked, incomplete, or unsafe.

• Produce a baseline architecture diagram and security findings.

• Approve the new sandbox trust boundary before implementation.


### Phase 1 — TapSafe intake and explainable analysis MVP

• Build message/URL submission flow.

• Extract multiple URLs and QR content.

• Reuse and test current URL analysis logic.

• Add message-context signals.

• Add an evidence-first verdict model and “unknown/no known indicators” semantics.

• Add tests for normalization, IDN, redirect, privacy redaction, and known fixtures.


### Phase 2 — Remote sandbox proof of concept

• Build a separate sandbox controller and disposable worker for a local lab.

• Use a controlled egress proxy and canary services.

• Use Playwright to render benign synthetic pages.

• Record actual navigation, request, form, download, popup, and blocked-action events.

• Stream screenshots or a controlled remote view to the dashboard.

• Do not enable arbitrary live URLs until containment tests pass.


### Phase 3 — Security hardening and evaluation

• Add DNS rebinding and redirect tests.

• Add private IPv4/IPv6 and metadata-range denial tests.

• Validate session cleanup, resource limits, and isolation between runs.

• Test malicious page fixtures in disposable infrastructure.

• Benchmark detection and containment separately.

• Complete a security review before enabling public remote inspection.


### Phase 4 — Mobile and extension integration

• Android share intent and QR/screenshot workflows.

• Browser-extension submit/analyze action and navigation warning.

• Remote inspection display in clients.

• iOS share extension after Android/web workflows stabilize.

• Optional default-browser mode only after consent, UX, and platform testing.


### Phase 5 — Research, release, and operations

• Create a reproducible benchmark corpus and evaluation report.

• Document limitations and threat model.

• Add privacy controls, deletion, retention, rate limits, and abuse monitoring.

• Package local development with documented Docker/VM setup.

• Prepare open-source documentation and demo scenarios.


## 18. One-Day Proof-of-Concept Scope

A one-day build should prove the workflow, not pretend to provide production-grade isolation.

**Build:**

• A web form accepting a text message or URL.

• URL extraction and current heuristic analysis.

• Three to five local synthetic pages (benign, lookalike, password form, redirect, and download attempt).

• A local disposable browser worker for those fixtures only.

• Screenshot or screenshot-sequence rendering in the UI.

• Structured event timeline with real worker observations.

• Demonstrable blocks for credential submission and download attempts.


**Do not build in the one-day scope:** public URL detonation, real-time WhatsApp interception, full Android/iOS application, production microVM orchestration, or unrestricted user interaction with arbitrary hostile websites.

## 19. Key Risks and Mitigations

• **False negatives:** Users may trust a malicious site. Avoid a “safe” guarantee and explain coverage and uncertainty.

• **False positives:** Legitimate links may be flagged. Show evidence, use calibrated thresholds, and allow users to report mistakes.

• **SSRF / DNS rebinding:** A worker or backend may reach private infrastructure. Enforce egress at the connection layer and every redirect; validate using canary tests.

• **Browser/sandbox escape:** The host or other workloads may be compromised. Use a separate VM/microVM boundary, no secrets, patching, and worker destruction.

• **Third-party data disclosure:** Private links/messages may leak to threat services. Default to local analysis, redact, and obtain informed consent before provider lookups.

• **Resource exhaustion:** Inspection sessions may consume excessive resources. Enforce CPU, memory, time, request quotas, and rate limits.

• **Misleading sandbox UI:** Users may assume a simulated view is secure. Display only observed events and label mock/demo mode clearly.

• **Mobile platform restrictions:** The app cannot inspect every other app's messages. Use share sheets and user-submitted content; describe limitations honestly.

• **Existing code security debt:** Legacy behavior may undermine the new sandbox. Audit, isolate, refactor incrementally, and add security regression tests.



## 20. Research and Portfolio Contribution

A defensible research contribution should focus on measurable integration and containment properties, not on claiming that phishing detection or browser sandboxing is new.

Potential research questions:

1) Does an evidence-fusion workflow improve phishing-risk explanation compared with URL-only scoring on a controlled dataset?

2) How reliably can a remote inspection worker block sensitive browser actions while preserving enough visual evidence for a non-expert to understand a phishing page?

3) What is the trade-off between interaction fidelity, containment strength, session startup latency, and resource cost?

4) How frequently do redirect, DNS, and network-policy controls prevent a worker from reaching internal/private destinations in a controlled adversarial test suite?


Potential contribution: a reproducible **message-to-isolated-inspection benchmark**, an event schema for browser containment decisions, and an open-source user-focused inspection workflow. Any publication claim must be supported by a literature review and comparison against current products and research.

## 21. Demonstration Script

1) Show a synthetic WhatsApp-style message that claims an account will be suspended and contains a shortened link.

2) Share/paste it into TapSafe.

3) Show extracted URLs and explainable warning signals.

4) Open the redirect and domain evidence.

5) Select “Inspect safely.”

6) Show the remote-rendered phishing-lookalike page.

7) Demonstrate that the password form cannot submit and a download or private-network canary request is blocked.

8) Open the event timeline and show the actual policy decisions.

9) Close the session and show worker cleanup confirmation.

10) Export the sanitized report.


Use only controlled synthetic pages and test accounts in the demonstration.

## 22. Repository and Reference Links

### Selected repository

The following repository files were inspected to establish the current implementation baseline.

• [AV-SAFE repository](https://github.com/Anmol-Malviya/AV-SAFE)

• [Root README](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/README.md)

• [Root agent instructions](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/AGENTS.md)

• [Web sandbox modal](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/web-app/src/components/SafeSandboxModal.js)

• [Web analysis API route](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/web-app/src/app/api/analyze/route.js)

• [Extension sandbox controller](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/extension/sandbox.js)

• [Extension background worker](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/extension/background.js)

• [Extension manifest](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/extension/manifest.json)

• [Android SandboxActivity](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/android-app/app/src/main/java/com/phishguard/SandboxActivity.kt)

• [Backend URL validation](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/backend/middleware/urlValidation.js)

• [Backend phishing engine](https://github.com/Anmol-Malviya/AV-SAFE/blob/main/backend/services/phishingEngine.js)


### Standards and security guidance to consult during implementation

Consult these official references when designing and validating the implementation.

• [OWASP Top 10 for LLM Applications](https://genai.owasp.org/) is not a core dependency, but may be relevant if AI message explanation is added.

• [OWASP Web Security Testing Guide](https://owasp.org/www-project-web-security-testing-guide/)

• [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

• [Playwright documentation](https://playwright.dev/docs/intro)

• [Android Sharesheet documentation](https://developer.android.com/training/sharing/send)

• [Android WebView security guidance](https://developer.android.com/privacy-and-security/risks/webview-unsafe-file-inclusion)

• [Chromium extension Manifest V3 documentation](https://developer.chrome.com/docs/extensions/develop)

• [Firecracker documentation](https://firecracker-microvm.github.io/)

• [gVisor documentation](https://gvisor.dev/docs/)


---

**Document end.** This specification describes the intended TapSafe product direction. It is not a statement that the current AV-SAFE repository already implements these capabilities, and it is not a certification of sandbox security.
