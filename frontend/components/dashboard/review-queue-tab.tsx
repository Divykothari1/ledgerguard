"use client";

import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Filter,
  Loader2,
  ShieldAlert,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { useState } from "react";

import {
  COMPLIANCE_FLAG_STATUS_OPTIONS,
  COMPLIANCE_SEVERITY_OPTIONS,
  ComplianceApiError,
  type ComplianceFlagStatus,
  type ComplianceSeverity,
  type EnrichedFlagItem,
  type ReviewDecision,
  type ReviewFlagResponse,
} from "@/lib/compliance";
import {
  formatExactAmount,
  formatShortDate,
  formatTimestamp,
  shortHash,
} from "@/lib/ingestion";

import {
  FlagStatusBadge,
  LlmProviderBadge,
  RiskStatusBadge,
  RuleCodeBadge,
  SeverityBadge,
} from "./status-badges";

interface ReviewQueueTabProps {
  flags: EnrichedFlagItem[];
  statusFilter: ComplianceFlagStatus | "";
  severityFilter: ComplianceSeverity | "";
  loading: boolean;
  onStatusFilterChange: (next: ComplianceFlagStatus | "") => void;
  onSeverityFilterChange: (next: ComplianceSeverity | "") => void;
  onSubmitReview: (
    flagId: string,
    decision: ReviewDecision,
    note: string | null
  ) => Promise<ReviewFlagResponse>;
}

interface BannerState {
  kind: "success" | "warning" | "error";
  title: string;
  detail: string;
}

function formatConfidence(score: number | null): string | null {
  if (score === null || !Number.isFinite(score)) return null;
  const pct = score <= 1 ? Math.round(score * 100) : Math.round(score);
  return `${Math.max(0, Math.min(100, pct))}%`;
}

export function ReviewQueueTab({
  flags,
  statusFilter,
  severityFilter,
  loading,
  onStatusFilterChange,
  onSeverityFilterChange,
  onSubmitReview,
}: ReviewQueueTabProps) {
  const [notesByFlag, setNotesByFlag] = useState<Record<string, string>>({});
  const [pendingAction, setPendingAction] = useState<{
    flagId: string;
    decision: ReviewDecision;
  } | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);

  const hasCustomFilter = statusFilter !== "open" || Boolean(severityFilter);

  async function handleDecision(flag: EnrichedFlagItem, decision: ReviewDecision) {
    setBanner(null);
    setPendingAction({ flagId: flag.id, decision });
    const noteText = (notesByFlag[flag.id] || "").trim() || null;

    try {
      const result = await onSubmitReview(flag.id, decision, noteText);
      setNotesByFlag((prev) => {
        const next = { ...prev };
        delete next[flag.id];
        return next;
      });

      const isStillFlagged =
        result.decision === "escalate" ||
        (result.decision === "approve" && result.remaining_open_flags > 0);

      setBanner({
        kind: isStillFlagged ? "warning" : "success",
        title: `${flag.vendor_name} — ${result.decision.toUpperCase()} (${result.risk_status})`,
        detail: result.message,
      });
    } catch (err) {
      setBanner({
        kind: "error",
        title:
          err instanceof ComplianceApiError
            ? err.status === 429
              ? "Rate limit reached (HTTP 429)"
              : `Review failed (HTTP ${err.status})`
            : "Review failed",
        detail:
          err instanceof ComplianceApiError
            ? err.message
            : "Could not submit your decision. Please try again.",
      });
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 mr-1">
            <Filter className="h-3.5 w-3.5" />
            <span>Filters</span>
          </span>

          <select
            aria-label="Filter flags by status"
            value={statusFilter}
            onChange={(e) =>
              onStatusFilterChange(e.target.value as ComplianceFlagStatus | "")
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          >
            {COMPLIANCE_FLAG_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter flags by severity"
            value={severityFilter}
            onChange={(e) =>
              onSeverityFilterChange(e.target.value as ComplianceSeverity | "")
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          >
            {COMPLIANCE_SEVERITY_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {hasCustomFilter && (
            <button
              type="button"
              onClick={() => {
                onStatusFilterChange("open");
                onSeverityFilterChange("");
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          {flags.length.toLocaleString("en-IN")} flag
          {flags.length === 1 ? "" : "s"} shown
        </p>
      </div>

      {banner && (
        <div
          role={banner.kind === "error" ? "alert" : "status"}
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            banner.kind === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : banner.kind === "warning"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {banner.kind === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : banner.kind === "warning" ? (
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            )}
            <div className="min-w-0">
              <p className="font-medium">{banner.title}</p>
              <p className="text-xs opacity-90 mt-0.5">{banner.detail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss review notification"
            className="shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-xl border border-slate-200 bg-slate-100/80"
            />
          ))}
        </div>
      ) : flags.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center gap-2">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium text-slate-900">
              {statusFilter === "open" && !severityFilter
                ? "No open compliance flags"
                : "No flags match the selected filters"}
            </p>
            <p className="text-xs text-slate-500">
              {statusFilter === "open" && !severityFilter
                ? "Click Run Compliance Scan above to evaluate pending transactions, or switch Status to view resolved flags."
                : "Adjust your status or severity filters to inspect other compliance flags."}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {flags.map((flag) => {
            const isFlagBusy = pendingAction?.flagId === flag.id;
            const confidence = formatConfidence(flag.confidence_score);
            const borderAccent =
              flag.status !== "open"
                ? "border-slate-200"
                : flag.severity === "high"
                ? "border-rose-200"
                : flag.severity === "medium"
                ? "border-amber-200"
                : "border-sky-200";

            return (
              <article
                key={flag.id}
                className={`rounded-xl border ${borderAccent} bg-white p-5 shadow-xs space-y-4`}
              >
                {/* Top row: vendor/meta & exact amount */}
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <RuleCodeBadge ruleCode={flag.rule_code} />
                      <SeverityBadge severity={flag.severity} />
                      <FlagStatusBadge status={flag.status} />
                      {flag.policy_citation && (
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
                          {flag.policy_citation}
                        </span>
                      )}
                    </div>

                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {flag.vendor_name}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          Invoice:{" "}
                          <span className="font-mono text-slate-700">
                            {flag.invoice_number || "—"}
                          </span>
                        </span>
                        <span className="text-slate-300">&middot;</span>
                        <span>
                          Date:{" "}
                          <span className="text-slate-700 tabular-nums">
                            {formatShortDate(flag.transaction_date)}
                          </span>
                        </span>
                        {flag.run_id && (
                          <>
                            <span className="text-slate-300">&middot;</span>
                            <span title={flag.run_id}>
                              Run:{" "}
                              <span className="font-mono text-slate-600">
                                {shortHash(flag.run_id, 8)}
                              </span>
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="sm:text-right shrink-0 space-y-1.5">
                    <p className="font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
                      {formatExactAmount(flag.amount, flag.currency)}
                    </p>
                    <div className="flex sm:justify-end items-center gap-1.5 flex-wrap">
                      <RiskStatusBadge status={flag.risk_status} />
                      {flag.llm_provider && (
                        <LlmProviderBadge provider={flag.llm_provider} />
                      )}
                      {confidence && (
                        <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200/80">
                          {confidence} conf
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Rule reason + advisory reasoning */}
                <div className="space-y-2.5">
                  <p className="text-sm text-slate-800">{flag.reason}</p>

                  {flag.reasoning && (
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-3 flex items-start gap-2.5">
                      <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Advisory Reasoning
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                          {flag.reasoning}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Inline HITL Analyst Decision or Reviewed summary */}
                {flag.status === "open" ? (
                  <div className="border-t border-slate-100 pt-4 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                      <input
                        type="text"
                        aria-label="Analyst review note"
                        placeholder="Optional analyst note (e.g., verified milestone invoice or duplicate confirmation)..."
                        value={notesByFlag[flag.id] || ""}
                        disabled={isFlagBusy}
                        onChange={(e) =>
                          setNotesByFlag((prev) => ({
                            ...prev,
                            [flag.id]: e.target.value,
                          }))
                        }
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60"
                      />

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isFlagBusy}
                          onClick={() => handleDecision(flag, "approve")}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isFlagBusy &&
                          pendingAction?.decision === "approve" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>Approve</span>
                        </button>

                        <button
                          type="button"
                          disabled={isFlagBusy}
                          onClick={() => handleDecision(flag, "reject")}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isFlagBusy &&
                          pendingAction?.decision === "reject" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          <span>Reject</span>
                        </button>

                        <button
                          type="button"
                          disabled={isFlagBusy}
                          onClick={() => handleDecision(flag, "escalate")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isFlagBusy &&
                          pendingAction?.decision === "escalate" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ArrowUpCircle className="h-3.5 w-3.5" />
                          )}
                          <span>Escalate</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      Status:{" "}
                      <span className="font-medium text-slate-700">
                        {flag.status}
                      </span>
                      {flag.reviewed_by && (
                        <>
                          {" "}
                          &middot; Reviewer:{" "}
                          <span className="font-mono text-slate-600">
                            {shortHash(flag.reviewed_by, 8)}
                          </span>
                        </>
                      )}
                    </span>
                    {flag.reviewed_at && (
                      <span className="tabular-nums">
                        Reviewed {formatTimestamp(flag.reviewed_at)}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
