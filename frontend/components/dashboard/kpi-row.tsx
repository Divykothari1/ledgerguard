"use client";

import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  IndianRupee,
} from "lucide-react";

import type { CurrencyTotal } from "@/lib/ingestion";

interface KpiRowProps {
  uploadedDocumentsCount: number;
  parsedTransactionsCount: number;
  autoApprovedCount: number;
  openFlagsCount: number;
  pausedRunsCount: number;
  volumeTotals: CurrencyTotal[];
  loading: boolean;
}

export function KpiRow({
  uploadedDocumentsCount,
  parsedTransactionsCount,
  autoApprovedCount,
  openFlagsCount,
  pausedRunsCount,
  volumeTotals,
  loading,
}: KpiRowProps) {
  const primaryVolume =
    volumeTotals.length > 0 ? volumeTotals[0].formatted : "₹0.00";
  const secondaryVolumes = volumeTotals.slice(1);
  const hasOpenFlags = openFlagsCount > 0;

  return (
    <section
      aria-label="Workspace metrics"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
    >
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Uploaded Documents
          </p>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-700 bg-slate-100">
            <FileText className="h-4 w-4" />
          </span>
        </div>
        {loading ? (
          <div className="mt-3 h-8 w-24 animate-pulse rounded-md bg-slate-200/80" />
        ) : (
          <p className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {uploadedDocumentsCount.toLocaleString("en-IN")}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-500">
          {parsedTransactionsCount.toLocaleString("en-IN")} parsed transactions
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Auto-Approved
          </p>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-emerald-700 bg-emerald-50">
            <CheckCircle2 className="h-4 w-4" />
          </span>
        </div>
        {loading ? (
          <div className="mt-3 h-8 w-24 animate-pulse rounded-md bg-slate-200/80" />
        ) : (
          <p className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {autoApprovedCount.toLocaleString("en-IN")}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-500">
          Of {parsedTransactionsCount.toLocaleString("en-IN")} total transactions
        </p>
      </div>

      <div
        className={`rounded-2xl border p-5 shadow-xs transition ${
          !loading && hasOpenFlags
            ? "border-rose-200 bg-rose-50/40 hover:border-rose-300"
            : "border-slate-200 bg-white hover:border-slate-300"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <p
            className={`text-xs font-medium uppercase tracking-wider ${
              !loading && hasOpenFlags ? "text-rose-700" : "text-slate-500"
            }`}
          >
            Open Review Flags
          </p>
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              !loading && hasOpenFlags
                ? "text-rose-700 bg-rose-100"
                : "text-emerald-700 bg-emerald-50"
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
          </span>
        </div>
        {loading ? (
          <div className="mt-3 h-8 w-24 animate-pulse rounded-md bg-slate-200/80" />
        ) : (
          <p
            className={`mt-2.5 text-2xl font-semibold tracking-tight tabular-nums ${
              hasOpenFlags ? "text-rose-800" : "text-slate-900"
            }`}
          >
            {openFlagsCount.toLocaleString("en-IN")}
          </p>
        )}
        <p
          className={`mt-1 text-xs ${
            !loading && hasOpenFlags ? "text-rose-700/90" : "text-slate-500"
          }`}
        >
          {hasOpenFlags
            ? `${pausedRunsCount.toLocaleString("en-IN")} paused HITL run${
                pausedRunsCount === 1 ? "" : "s"
              }`
            : "All clear — no open flags"}
        </p>
      </div>

      <div className="rounded-2xl border border-emerald-900/20 bg-[#0b1220] p-5 text-white shadow-xs relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full bg-emerald-500/20 blur-2xl"
        />
        <div className="relative z-10 flex items-start justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-300">
            Total Volume
          </p>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/25">
            <IndianRupee className="h-4 w-4" />
          </span>
        </div>
        {loading ? (
          <div className="relative z-10 mt-3 h-8 w-36 animate-pulse rounded-md bg-slate-700/70" />
        ) : (
          <p className="relative z-10 mt-2.5 text-2xl font-semibold tracking-tight text-white font-mono tabular-nums break-all">
            {primaryVolume}
          </p>
        )}
        {!loading && secondaryVolumes.length > 0 ? (
          <div className="relative z-10 mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs font-mono text-emerald-300">
            {secondaryVolumes.map((item) => (
              <span key={item.currency}>
                + {item.formatted} {item.currency}
              </span>
            ))}
          </div>
        ) : (
          <p className="relative z-10 mt-1 text-xs text-slate-400">
            {volumeTotals.length > 0
              ? `Exact sum (${volumeTotals[0].currency})`
              : "Exact decimal sum (INR)"}
          </p>
        )}
      </div>
    </section>
  );
}
