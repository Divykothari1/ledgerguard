"use client";

import { ArrowUpRight, FolderOpen } from "lucide-react";

import {
  formatFileSize,
  formatTimestamp,
  shortHash,
  type DocumentItem,
} from "@/lib/ingestion";

import { DocumentStatusBadge, DocumentTypeBadge } from "./status-badges";

interface DocumentsTabProps {
  documents: DocumentItem[];
  loading: boolean;
  onViewTransactions: (documentId: string) => void;
}

export function DocumentsTab({
  documents,
  loading,
  onViewTransactions,
}: DocumentsTabProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <th className="px-4 py-3">Original Filename</th>
            <th className="px-4 py-3">Doc Type</th>
            <th className="px-4 py-3">Size</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3 text-right">Rows</th>
            <th className="px-4 py-3">SHA-256</th>
            <th className="px-4 py-3">Uploaded</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {loading ? (
            Array.from({ length: 4 }).map((_, idx) => (
              <tr key={idx}>
                {Array.from({ length: 8 }).map((__, colIdx) => (
                  <td key={colIdx} className="px-4 py-3.5">
                    <div className="h-4 animate-pulse rounded bg-slate-200/70" />
                  </td>
                ))}
              </tr>
            ))
          ) : documents.length === 0 ? (
            <tr>
              <td colSpan={8} className="px-6 py-14 text-center">
                <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                    <FolderOpen className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-medium text-slate-900">
                    No documents uploaded yet
                  </p>
                  <p className="text-xs text-slate-500">
                    Upload a CSV ledger, Invoice PDF, or Policy PDF using the
                    panel above.
                  </p>
                </div>
              </td>
            </tr>
          ) : (
            documents.map((doc) => (
              <tr
                key={doc.id}
                className="transition hover:bg-slate-50/70 align-middle"
              >
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900 break-all max-w-[240px]">
                    {doc.original_filename}
                  </p>
                  {doc.error_message && (
                    <p className="mt-0.5 text-xs text-red-600 max-w-[260px]">
                      {doc.error_message}
                    </p>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <DocumentTypeBadge docType={doc.doc_type} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 tabular-nums">
                  {formatFileSize(doc.file_size_bytes)}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <DocumentStatusBadge status={doc.status} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                  {doc.row_count !== null
                    ? doc.row_count.toLocaleString("en-IN")
                    : "—"}
                </td>
                <td
                  className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500"
                  title={doc.file_hash}
                >
                  {shortHash(doc.file_hash, 12)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 tabular-nums">
                  {formatTimestamp(doc.created_at)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  {doc.doc_type === "transactions_csv" &&
                  doc.status === "parsed" ? (
                    <button
                      type="button"
                      onClick={() => onViewTransactions(doc.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100"
                    >
                      <span>View rows</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
