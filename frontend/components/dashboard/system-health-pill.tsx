"use client";

import { Activity, Database, Server } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { ServiceProbe, SystemHealthResponse } from "@/lib/system";

interface SystemHealthPillProps {
  health: SystemHealthResponse | null;
  loading: boolean;
}

function formatLatency(probe: ServiceProbe): string {
  if (probe.status === "disabled") return "disabled";
  if (probe.latency_ms === null || !Number.isFinite(probe.latency_ms)) {
    return probe.status;
  }
  return `${probe.latency_ms.toFixed(1)} ms`;
}

function dotColor(status: ServiceProbe["status"]): string {
  if (status === "up") return "bg-emerald-500";
  if (status === "disabled") return "bg-slate-400";
  return "bg-rose-500";
}

export function SystemHealthPill({ health, loading }: SystemHealthPillProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handleOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const status = health?.status ?? null;
  const pillStyle = loading && !health
    ? "border-slate-200 bg-white text-slate-500"
    : status === "ok"
    ? "border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-50"
    : status === "degraded"
    ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100/70"
    : "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100/70";

  const indicatorClass = loading && !health
    ? "bg-slate-300 animate-pulse"
    : status === "ok"
    ? "bg-emerald-500"
    : status === "degraded"
    ? "bg-amber-500"
    : "bg-rose-500";

  const label = loading && !health
    ? "Checking API..."
    : status === "ok"
    ? "API Healthy"
    : status === "degraded"
    ? "Redis Degraded"
    : "DB Offline";

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="System health status"
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${pillStyle}`}
      >
        <span className={`h-2 w-2 rounded-full ${indicatorClass}`} />
        <span>{label}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="System health details"
          className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg shadow-slate-900/10 z-30 text-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
              <Activity className="h-3.5 w-3.5 text-emerald-600" />
              <span>System Health</span>
            </span>
            {health && (
              <span className="font-mono text-[10px] text-slate-500">
                v{health.version} &middot; {health.phase}
              </span>
            )}
          </div>

          {!health ? (
            <p className="text-slate-500">Probing /api/v1/health...</p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-700">
                  <Database className="h-3.5 w-3.5 text-slate-400" />
                  <span>PostgreSQL</span>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1.5 font-mono font-medium text-slate-900">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${dotColor(
                        health.postgres.status
                      )}`}
                    />
                    {health.postgres.status}
                  </span>
                  <p className="font-mono text-[10px] text-slate-500">
                    {formatLatency(health.postgres)}
                  </p>
                </div>
              </div>

              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-700">
                  <Server className="h-3.5 w-3.5 text-slate-400" />
                  <span>Redis Cache</span>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1.5 font-mono font-medium text-slate-900">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${dotColor(
                        health.redis.status
                      )}`}
                    />
                    {health.redis.status}
                  </span>
                  <p className="font-mono text-[10px] text-slate-500">
                    {formatLatency(health.redis)}
                  </p>
                </div>
              </div>

              {(health.postgres.error || health.redis.error) && (
                <div className="border-t border-slate-100 pt-2 text-[11px] text-amber-800 break-words">
                  {health.postgres.error && (
                    <p>DB: {health.postgres.error}</p>
                  )}
                  {health.redis.error && (
                    <p>Redis: {health.redis.error}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
