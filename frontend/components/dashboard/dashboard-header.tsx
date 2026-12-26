"use client";

import { Loader2, LogOut, ShieldCheck } from "lucide-react";
import Link from "next/link";

import type { AuthUser } from "@/lib/auth";

interface DashboardHeaderProps {
  user: AuthUser;
  loggingOut: boolean;
  onLogout: () => void;
}

export function DashboardHeader({
  user,
  loggingOut,
  onLogout,
}: DashboardHeaderProps) {
  const initials = user.full_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <Link href="/dashboard" className="inline-flex items-center gap-2.5 shrink-0">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0b1220] shadow-xs">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-base font-semibold tracking-tight text-slate-900">
              LedgerGuard
            </span>
            <span className="hidden sm:inline-block rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 ring-1 ring-inset ring-emerald-200">
              Compliance Copilot
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-3 min-w-0">
          <div className="hidden md:flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 pl-2 pr-3.5 py-1.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0b1220] text-xs font-semibold text-emerald-400">
              {initials || "LG"}
            </span>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-medium text-slate-900">
                  {user.full_name}
                </span>
                <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                  {user.role}
                </span>
                <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-700 ring-1 ring-inset ring-emerald-200/80">
                  {user.auth_provider}
                </span>
              </div>
              <p className="truncate text-xs text-slate-500 mt-0.5">
                {user.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loggingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>

      {/* Compact user chip for narrow mobile screens */}
      <div className="md:hidden border-t border-slate-100 px-4 py-2 bg-slate-50/70 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <span className="font-medium text-slate-900">{user.full_name}</span>
          <span className="mx-1.5 text-slate-300">&middot;</span>
          <span className="text-slate-500 truncate">{user.email}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
            {user.role}
          </span>
          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium uppercase text-emerald-700 ring-1 ring-inset ring-emerald-200/80">
            {user.auth_provider}
          </span>
        </div>
      </div>
    </header>
  );
}
