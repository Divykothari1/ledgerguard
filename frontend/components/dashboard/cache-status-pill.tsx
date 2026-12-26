"use client";

import { Zap } from "lucide-react";

import type { CacheHeaderStatus } from "@/lib/system";

interface CacheStatusPillProps {
  status: CacheHeaderStatus | null;
}

export function CacheStatusPill({ status }: CacheStatusPillProps) {
  const style =
    status === "HIT"
      ? "border-emerald-200 bg-emerald-50/80 text-emerald-700"
      : status === "MISS"
      ? "border-sky-200 bg-sky-50/80 text-sky-700"
      : status === "BYPASS"
      ? "border-amber-200 bg-amber-50/80 text-amber-800"
      : "border-slate-200 bg-slate-50 text-slate-500";

  return (
    <span
      title="Latest X-Cache response header from GET API calls"
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 font-mono text-[11px] font-medium ${style}`}
    >
      <Zap className="h-3 w-3" />
      <span>Cache: {status ?? "—"}</span>
    </span>
  );
}
