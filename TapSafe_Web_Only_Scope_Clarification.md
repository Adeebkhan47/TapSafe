# TapSafe Scope Clarification — Web Application Only

**This note supersedes older TapSafe specification sections that describe mobile apps or browser extensions for the current release.**

## Current release scope

TapSafe will be developed as a **web application only**, by adapting the AV-SAFE repository that is already present in the Antigravity project folder.

The current work includes:

- Existing Next.js/React web application.
- Existing Node.js backend and API services.
- Browser-based message and URL submission.
- Screenshot/image upload and optional QR/OCR extraction.
- Explainable phishing analysis.
- A disposable remote browser inspection service.
- Controlled screenshots/remote rendering, event timeline, and reports.
- Server-side containment, privacy, and abuse prevention.

## Out of scope for this release

- Android application.
- iOS application.
- Native mobile share integrations.
- Direct access to WhatsApp, Telegram, SMS, or other apps' private data.
- Browser extension development.

Existing `android-app/` and `extension/` folders should be left untouched. They may be noted as possible future work, but must not appear in the current implementation task breakdown.

## Workspace instruction

AV-SAFE is already in the current Antigravity project folder. Do not clone, fork, download, reinitialize, or create another copy. Inspect and plan modifications against the existing workspace repository. Preserve local changes and inspect `git status` before any future work.

## Planning instruction

The immediate task is to produce a repository audit, web-only implementation plan, and web-only security threat model. Do not modify application source code or implement features until the plan has been reviewed and explicitly approved.
