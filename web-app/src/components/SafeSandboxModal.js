"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Lock,
  Monitor,
  Terminal,
  AlertTriangle,
  X,
  ShieldCheck,
  ShieldAlert,
  Download,
  ArrowDown,
  ArrowUp,
  Play,
  Trash2,
  FlaskConical,
  CheckCircle2,
  Ban,
  Activity
} from "lucide-react";
import { modalBackdrop, modalContent } from "@/lib/animations";

export default function SafeSandboxModal({
  showSandbox,
  setShowSandbox,
  scanResult,
  sandboxTab,
  setSandboxTab,
  selectedFixture = "lookalike-login",
  setSelectedFixture,
}) {
  const [capabilities, setCapabilities] = useState(null);
  const [fixtures, setFixtures] = useState([]);
  const [localFixture, setLocalFixture] = useState("lookalike-login");
  const activeFixture = setSelectedFixture ? selectedFixture : localFixture;
  const updateFixture = setSelectedFixture || setLocalFixture;
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    if (!showSandbox) return;
    let cancelled = false;
    fetch("/api/sandbox/sessions", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          setCapabilities(data.capabilities || null);
          setFixtures(Array.isArray(data.fixtures) ? data.fixtures : []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg("Unable to query sandbox worker capabilities.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showSandbox]);

  const destroyCurrentSession = useCallback(async (targetId) => {
    const idToDestroy = targetId || session?.id;
    if (!idToDestroy) return;
    try {
      const res = await fetch(`/api/sandbox/sessions/${idToDestroy}`, {
        method: "DELETE",
      });
      if (res.ok) {
        const data = await res.json();
        setSession(data.session);
      }
    } catch {
      // ignore cleanup errors
    }
  }, [session?.id]);

  const handleClose = async () => {
    if (session?.id && session?.status === "running") {
      await destroyCurrentSession(session.id);
    }
    setShowSandbox(false);
  };

  const startSession = async ({ fixtureSlug = null, targetUrl = null }) => {
    setLoading(true);
    setErrorMsg(null);
    if (session?.id && session?.status === "running") {
      await destroyCurrentSession(session.id);
    }
    try {
      const res = await fetch("/api/sandbox/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fixtureSlug, targetUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Sandbox failed closed.");
        if (data.session) setSession(data.session);
      } else {
        setSession(data.session);
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to contact sandbox controller.");
    } finally {
      setLoading(false);
    }
  };

  const runAllowlistedAction = async (action) => {
    if (!session?.id || session.status !== "running") return;
    setActionLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/sandbox/sessions/${session.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Action blocked or failed.");
      } else {
        setSession(data.session);
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to execute sandbox action.");
    } finally {
      setActionLoading(false);
    }
  };

  const exportSanitizedReport = () => {
    const report = {
      exportedAt: new Date().toISOString(),
      platform: "TapSafe Web Inspection",
      disclaimer:
        "No known indicators does not guarantee a website is safe. Events below are recorded only from enforcement controls.",
      analysis: scanResult
        ? {
            verdict: scanResult.verdict || scanResult.rating,
            riskScore: scanResult.riskScore,
            redactedUrl: scanResult.redactedUrl || scanResult.url,
            extractedIndicators: scanResult.extractedIndicators || [],
            evidence: scanResult.evidence || [],
            privacy: scanResult.privacy || { rawMessageRetained: false, thirdPartyShared: false },
          }
        : null,
      sandboxSession: session
        ? {
            id: session.id,
            status: session.status,
            mode: session.mode,
            fixtureSlug: session.fixtureSlug,
            initialUrlRedacted: session.initialUrlRedacted,
            policyVersion: session.policyVersion,
            startedAt: session.startedAt,
            endedAt: session.endedAt,
            cleanupConfirmed: session.cleanupConfirmed,
            pageSummary: session.pageSummary,
            events: session.events,
          }
        : null,
    };

    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tapsafe-report-${session?.id || Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const blockedCount = (session?.events || []).filter((e) => e.decision === "blocked").length;

  return (
    <AnimatePresence>
      {showSandbox && (
        <motion.div
          key="sandbox-modal-overlay"
          variants={modalBackdrop}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-sm"
          onClick={handleClose}
        >
          <motion.div
            variants={modalContent}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl flex flex-col h-[88vh] overflow-hidden"
          >
            {/* Header */}
            <div className="bg-slate-100 px-4 h-12 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-xs font-bold text-[#101D36]">
                <Lock className="h-3.5 w-3.5 text-[#1463FF]" />
                <span>TapSafe Disposable Remote Browser Worker</span>
                {session && (
                  <span
                    className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      session.status === "running"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : session.status === "destroyed"
                        ? "bg-slate-200 text-slate-700 border-slate-300"
                        : "bg-rose-50 text-rose-700 border-rose-200"
                    }`}
                  >
                    {session.status.toUpperCase()}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exportSanitizedReport}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-[#101D36] hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#1463FF]" />
                  Export Sanitized Report
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="p-1 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-[#101D36] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Session Launcher Bar */}
            <div className="bg-slate-50 border-b border-slate-200 p-3 px-4 flex flex-wrap items-center gap-2.5 shrink-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#101D36]">
                <FlaskConical className="h-4 w-4 text-[#1463FF]" />
                <span>Synthetic Lab Fixture:</span>
              </div>
              <select
                value={activeFixture}
                onChange={(e) => updateFixture(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#101D36] outline-none"
              >
                {(fixtures.length > 0
                  ? fixtures
                  : [
                      { slug: "benign-portal", title: "Benign Campus Portal" },
                      { slug: "lookalike-login", title: "Lookalike Login + Password/OTP" },
                      { slug: "credential-trap", title: "Card & Permission Trap" },
                      { slug: "redirect-chain", title: "Multi-Hop Redirect Chain" },
                      { slug: "download-lure", title: "Download & Popup Lure" },
                      { slug: "canary-ssrf", title: "SSRF & Metadata Canary" },
                    ]
                ).map((f) => (
                  <option key={f.slug} value={f.slug}>
                    {f.title} ({f.slug})
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={loading}
                onClick={() => startSession({ fixtureSlug: activeFixture })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1463FF] hover:bg-[#0D52DD] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{loading ? "Starting Worker..." : "Inspect Lab Fixture"}</span>
              </button>

              {scanResult?.url && !scanResult.url.startsWith("(") && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => startSession({ targetUrl: scanResult.url })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[#101D36] text-xs font-semibold cursor-pointer disabled:opacity-50"
                  title="Attempt inspecting the submitted URL under fail-closed policy"
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                  <span>Inspect Submitted URL</span>
                </button>
              )}

              {session?.status === "running" && (
                <button
                  type="button"
                  onClick={() => destroyCurrentSession(session.id)}
                  className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Destroy Worker</span>
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2 shrink-0">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">Containment Policy Notice</span>
                  <span>{errorMsg}</span>
                </div>
              </div>
            )}

            {/* Main Workspace */}
            <div className="flex-1 flex overflow-hidden">
              {/* Left Containment Sidebar */}
              <div className="w-64 border-r border-slate-200 bg-slate-50/60 p-4 space-y-4 overflow-y-auto hidden md:block shrink-0">
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl space-y-1">
                  <span className="text-[11px] font-bold text-[#1463FF] flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5" /> Active Containment
                  </span>
                  <p className="text-[10px] text-slate-600 leading-relaxed">
                    Runs in a fresh ephemeral Chromium profile outside your browser tab. Egress, forms, downloads, popups, clipboard, and device permissions are intercepted at the worker boundary.
                  </p>
                </div>

                <div className="space-y-1.5 text-[11px]">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                    Session Telemetry
                  </span>
                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Mode</span>
                      <span className="font-mono font-semibold text-[#101D36]">
                        {session?.mode || "lab_only"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Policy</span>
                      <span className="font-mono text-[10px] text-[#101D36]">
                        {session?.policyVersion || capabilities?.policyVersion || "tapsafe-v1"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Observed Events</span>
                      <span className="font-bold text-[#101D36]">{session?.events?.length || 0}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Blocked Actions</span>
                      <span className="font-bold text-rose-600">{blockedCount}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Cleanup Confirmed</span>
                      <span className="font-bold text-emerald-700">
                        {session ? (session.cleanupConfirmed ? "Yes" : "Active") : "—"}
                      </span>
                    </div>
                  </div>
                </div>

                {session?.status === "running" && (
                  <div className="space-y-2">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                      Allowlisted Interactions
                    </span>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => runAllowlistedAction("scroll_down")}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-[#101D36] cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" /> Scroll Down
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => runAllowlistedAction("scroll_up")}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-[#101D36] cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" /> Scroll Up
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => runAllowlistedAction("test_form_block")}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 hover:bg-amber-100 text-xs font-semibold text-amber-900 cursor-pointer"
                    >
                      <Ban className="h-3.5 w-3.5" /> Test Form Submit Block
                    </button>
                  </div>
                )}
              </div>

              {/* Right Content Tabs */}
              <div className="flex-1 flex flex-col bg-slate-100 overflow-hidden">
                <div className="flex border-b border-slate-200 bg-white px-4 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSandboxTab("render")}
                    className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 cursor-pointer ${
                      sandboxTab === "render"
                        ? "border-[#1463FF] text-[#1463FF]"
                        : "border-transparent text-slate-500 hover:text-[#101D36]"
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" /> Remote Screenshot View
                  </button>
                  <button
                    type="button"
                    onClick={() => setSandboxTab("console")}
                    className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 cursor-pointer ${
                      sandboxTab === "console"
                        ? "border-[#1463FF] text-[#1463FF]"
                        : "border-transparent text-slate-500 hover:text-[#101D36]"
                    }`}
                  >
                    <Terminal className="h-3.5 w-3.5" /> Observed Event Timeline ({session?.events?.length || 0})
                  </button>
                </div>

                <div className="flex-1 p-4 overflow-y-auto">
                  {sandboxTab === "render" && (
                    <div className="h-full flex flex-col gap-3">
                      {session?.screenshotDataUrl ? (
                        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                            <span className="font-bold text-[#101D36] truncate">
                              {session.pageSummary?.title || "Remote Rendered View"}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 truncate max-w-xs">
                              {session.pageSummary?.finalUrlRedacted}
                            </span>
                          </div>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={session.screenshotDataUrl}
                            alt="Remote disposable browser screenshot"
                            className="w-full h-auto object-contain max-h-[58vh] bg-slate-900/5"
                          />
                        </div>
                      ) : (
                        <div className="bg-white rounded-xl border border-slate-200 h-full p-8 flex flex-col items-center justify-center text-center">
                          <div className="p-4 rounded-full bg-blue-50 text-[#1463FF] mb-3">
                            <Activity className="h-8 w-8" />
                          </div>
                          <h4 className="font-bold text-base text-[#101D36]">
                            {session?.status === "destroyed"
                              ? "Disposable Worker Destroyed & Profile Purged"
                              : "Ready for Safe Remote Inspection"}
                          </h4>
                          <p className="text-xs text-slate-500 max-w-md mt-1.5 leading-relaxed">
                            {session?.status === "destroyed"
                              ? `Session ${session.id} ended (${session.cleanupConfirmed ? "temporary profile deleted" : "cleanup logged"}). Select a synthetic lab fixture above to start a fresh worker.`
                              : "Select a local synthetic lab fixture above and click \"Inspect Lab Fixture\" to spawn a fresh disposable browser worker and capture a real remote screenshot."}
                          </p>
                          {session?.status === "destroyed" && session.cleanupConfirmed && (
                            <span className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Worker Cleanup Confirmed
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {sandboxTab === "console" && (
                    <div className="bg-slate-950 border border-slate-900 rounded-xl p-4 font-mono text-xs text-slate-200 h-full overflow-y-auto space-y-2">
                      {!session?.events?.length ? (
                        <div className="text-slate-400">
                          No real enforcement events recorded yet. Start an inspection session to observe live worker telemetry.
                        </div>
                      ) : (
                        session.events.map((evt) => {
                          const badgeCls =
                            evt.decision === "blocked"
                              ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                              : evt.decision === "allowed"
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                              : "bg-sky-500/20 text-sky-300 border-sky-500/40";
                          return (
                            <div
                              key={evt.id}
                              className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 flex flex-col gap-1"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2">
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase ${badgeCls}`}>
                                    {evt.decision}
                                  </span>
                                  <span className="font-bold text-white">{evt.eventType}</span>
                                  <span className="text-slate-400">@{evt.host}</span>
                                </div>
                                <span className="text-[10px] text-slate-500">
                                  {new Date(evt.timestamp).toLocaleTimeString()}
                                </span>
                              </div>
                              <div className="text-slate-300 text-[11px]">{evt.reason}</div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
