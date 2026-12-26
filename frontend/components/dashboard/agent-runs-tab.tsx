"use client";

import { Bot, ChevronDown, ChevronRight, Filter, X } from "lucide-react";
import { useState } from "react";

import {
  COMPLIANCE_RUN_STATUS_OPTIONS,
  type ComplianceRunItem,
  type ComplianceRunStatus,
} from "@/lib/compliance";
import { formatTimestamp } from "@/lib/ingestion";

import { LlmProviderBadge, RunStatusBadge } from "./status-badges";

interface AgentRunsTabProps {
  runs: ComplianceRunItem[];
  statusFilter: ComplianceRunStatus | "";
  loading: boolean;
  onStatusFilterChange: (next: ComplianceRunStatus | "") => void;
}

export function AgentRunsTab({
  runs,
  statusFilter,
  loading,
  onStatusFilterChange,
}: AgentRunsTabProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 mr-1">
            <Filter className="h-3.5 w-3.5" />
            <span>Status</span>
          </span>

          <select
            aria-label="Filter agent runs by status"
            value={statusFilter}
            onChange={(e) =>
              onStatusFilterChange(e.target.value as ComplianceRunStatus | "")
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          >
            {COMPLIANCE_RUN_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {statusFilter && (
            <button
              type="button"
              onClick={() => onStatusFilterChange("")}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          {runs.length.toLocaleString("en-IN")} run
          {runs.length === 1 ? "" : "s"} shown
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-xl border border-slate-200 bg-slate-100/80"
            />
          ))}
        </div>
      ) : runs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
              <Bot className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium text-slate-900">
              {statusFilter
                ? "No agent runs match this status"
                : "No compliance agent runs yet"}
            </p>
            <p className="text-xs text-slate-500">
              Click Run Compliance Scan to launch LangGraph compliance checks
              over pending transactions.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {runs.map((run) => {
            const expanded = Boolean(expandedIds[run.id]);
            return (
              <div
                key={run.id}
                className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300"
              >
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-medium text-slate-900 break-all">
                      {run.thread_id}
                    </span>
                    <RunStatusBadge status={run.status} />
                    <LlmProviderBadge provider={run.llm_provider} />
                  </div>

                  <time className="text-xs text-slate-500 tabular-nums shrink-0">
                    Updated {formatTimestamp(run.updated_at)}
                  </time>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span>
                    Node:{" "}
                    <span className="font-mono font-medium text-slate-800">
                      {run.current_node}
                    </span>
                  </span>
                  <span>
                    Decision:{" "}
                    <span className="font-mono font-medium text-slate-800">
                      {run.decision || "—"}
                    </span>
                  </span>
                  {run.decision_note && (
                    <span className="text-slate-700">
                      Note:{" "}
                      <span className="italic">&ldquo;{run.decision_note}&rdquo;</span>
                    </span>
                  )}
                </div>

                <div className="mt-2.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(run.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <span>{expanded ? "Hide state JSON" : "View state JSON"}</span>
                  </button>

                  {expanded && (
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0b1220] p-3 text-xs leading-relaxed text-emerald-200 font-mono">
                      {JSON.stringify(run.state_json, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
