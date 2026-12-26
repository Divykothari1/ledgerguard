"use client";

import { ChevronDown, ChevronRight, History } from "lucide-react";
import { useState } from "react";

import { formatTimestamp, type AuditLogItem } from "@/lib/ingestion";

import { ActionBadge, ActorTypeBadge } from "./status-badges";

interface AuditLogsTabProps {
  logs: AuditLogItem[];
  loading: boolean;
}

export function AuditLogsTab({ logs, loading }: AuditLogsTabProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  if (loading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="h-16 animate-pulse rounded-xl border border-slate-200 bg-slate-100/80"
          />
        ))}
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
        <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
            <History className="h-5 w-5" />
          </span>
          <p className="text-sm font-medium text-slate-900">
            No audit events recorded yet
          </p>
          <p className="text-xs text-slate-500">
            Every upload, CSV parse, and future agent decision is appended here
            chronologically.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ol className="relative space-y-3 border-l border-slate-200 ml-2.5 pl-6">
      {logs.map((entry) => {
        const hasMetadata =
          entry.metadata_json !== null &&
          Object.keys(entry.metadata_json).length > 0;
        const expanded = Boolean(expandedIds[entry.id]);

        return (
          <li key={entry.id} className="relative">
            <span
              aria-hidden="true"
              className="absolute -left-[30px] top-4 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500 shadow-xs"
            />
            <div className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ActionBadge action={entry.action} />
                  <ActorTypeBadge actorType={entry.actor_type} />
                  <span className="text-xs text-slate-500">
                    Entity:{" "}
                    <span className="font-medium text-slate-700">
                      {entry.entity_type}
                    </span>
                    {entry.entity_id && (
                      <span
                        className="ml-1 font-mono text-[11px] text-slate-400"
                        title={entry.entity_id}
                      >
                        ({entry.entity_id.slice(0, 8)}…)
                      </span>
                    )}
                  </span>
                </div>

                <time className="text-xs text-slate-500 tabular-nums shrink-0">
                  {formatTimestamp(entry.created_at)}
                </time>
              </div>

              {hasMetadata && (
                <div className="mt-2.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(entry.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <span>{expanded ? "Hide metadata" : "View metadata JSON"}</span>
                  </button>

                  {expanded && (
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0b1220] p-3 text-xs leading-relaxed text-emerald-200 font-mono">
                      {JSON.stringify(entry.metadata_json, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
