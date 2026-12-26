"use client";

import {
  ChevronLeft,
  ChevronRight,
  Filter,
  ReceiptText,
  X,
} from "lucide-react";

import {
  RISK_STATUS_OPTIONS,
  formatExactAmount,
  formatShortDate,
  type DocumentItem,
  type RiskStatus,
  type TransactionItem,
} from "@/lib/ingestion";

import { RiskStatusBadge } from "./status-badges";

interface TransactionsTabProps {
  items: TransactionItem[];
  total: number;
  limit: number;
  offset: number;
  documents: DocumentItem[];
  selectedDocumentId: string;
  selectedRiskStatus: RiskStatus | "";
  loading: boolean;
  onDocumentFilterChange: (documentId: string) => void;
  onRiskStatusFilterChange: (riskStatus: RiskStatus | "") => void;
  onPageChange: (nextOffset: number) => void;
}

export function TransactionsTab({
  items,
  total,
  limit,
  offset,
  documents,
  selectedDocumentId,
  selectedRiskStatus,
  loading,
  onDocumentFilterChange,
  onRiskStatusFilterChange,
  onPageChange,
}: TransactionsTabProps) {
  const hasFilters = Boolean(selectedDocumentId || selectedRiskStatus);
  const startRow = total === 0 ? 0 : offset + 1;
  const endRow = Math.min(offset + items.length, total);
  const canPrev = offset > 0 && !loading;
  const canNext = offset + limit < total && !loading;

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 mr-1">
            <Filter className="h-3.5 w-3.5" />
            <span>Filters</span>
          </span>

          <select
            aria-label="Filter by document"
            value={selectedDocumentId}
            onChange={(e) => onDocumentFilterChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 max-w-[260px]"
          >
            <option value="">All Documents</option>
            {documents.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.original_filename}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by risk status"
            value={selectedRiskStatus}
            onChange={(e) =>
              onRiskStatusFilterChange(e.target.value as RiskStatus | "")
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          >
            <option value="">All Statuses</option>
            {RISK_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                onDocumentFilterChange("");
                onRiskStatusFilterChange("");
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          {total === 0
            ? "0 transactions"
            : `Showing ${startRow}–${endRow} of ${total.toLocaleString("en-IN")}`}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[780px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Vendor</th>
              <th className="px-4 py-3">Invoice #</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Currency</th>
              <th className="px-4 py-3">Risk Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {loading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={idx}>
                  {Array.from({ length: 7 }).map((__, colIdx) => (
                    <td key={colIdx} className="px-4 py-3.5">
                      <div className="h-4 animate-pulse rounded bg-slate-200/70" />
                    </td>
                  ))}
                </tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-14 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                      <ReceiptText className="h-5 w-5" />
                    </span>
                    <p className="text-sm font-medium text-slate-900">
                      {hasFilters
                        ? "No matching transactions"
                        : "No transactions ingested yet"}
                    </p>
                    <p className="text-xs text-slate-500">
                      {hasFilters
                        ? "Try clearing your document or risk status filter."
                        : "Upload a Transactions CSV above to parse and inspect ledger entries."}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              items.map((tx) => (
                <tr
                  key={tx.id}
                  className="transition hover:bg-slate-50/70 align-middle"
                >
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 tabular-nums">
                    {formatShortDate(tx.transaction_date)}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">
                      {tx.vendor_name}
                    </p>
                    {tx.description && (
                      <p className="mt-0.5 line-clamp-1 max-w-xs text-xs text-slate-500">
                        {tx.description}
                      </p>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700">
                    {tx.invoice_number || "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                    {tx.category || "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums">
                    {formatExactAmount(tx.amount, tx.currency)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                    {tx.currency}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <RiskStatusBadge status={tx.risk_status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {total > limit && (
        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-slate-500 tabular-nums">
            Page {Math.floor(offset / limit) + 1} of{" "}
            {Math.max(1, Math.ceil(total / limit))}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canPrev}
              onClick={() => onPageChange(Math.max(0, offset - limit))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={!canNext}
              onClick={() => onPageChange(offset + limit)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
