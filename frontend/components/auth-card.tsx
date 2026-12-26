"use client";

import { motion } from "framer-motion";
import { ShieldCheck, Lock, KeyRound, Activity } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

interface AuthCardProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}

const HIGHLIGHTS = [
  {
    icon: Lock,
    title: "Argon2id password security",
    description: "Memory-hard hashing powered by pwdlib with transparent upgrades.",
  },
  {
    icon: KeyRound,
    title: "Short-lived JWT sessions",
    description: "15-minute access tokens paired with revocable, rotated refresh tokens.",
  },
  {
    icon: Activity,
    title: "Instant session revocation",
    description: "SHA-256 refresh hashes stored in Postgres with reuse detection.",
  },
];

export function AuthCard({ title, subtitle, children, footer }: AuthCardProps) {
  return (
    <div className="min-h-screen bg-[#f6f8fb] flex">
      {/* Left brand panel */}
      <aside className="hidden lg:flex lg:w-[46%] xl:w-[44%] bg-[#0b1220] text-white relative overflow-hidden flex-col justify-between p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-emerald-500/20 blur-3xl"
        />

        <div className="relative z-10">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-400/30">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </span>
            <span className="text-lg font-semibold tracking-tight">
              LedgerGuard
            </span>
          </Link>
        </div>

        <div className="relative z-10 space-y-8 max-w-md">
          <div className="space-y-3">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-emerald-400">
              Financial Control Workspace
            </p>
            <h2 className="text-3xl font-semibold tracking-tight leading-tight text-white">
              Security-first authentication built for modern finance teams.
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Sign in to access your protected LedgerGuard environment with
              hardware-grade password hashing and revocable session management.
            </p>
          </div>

          <ul className="space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, title: itemTitle, description }) => (
              <li key={itemTitle} className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 ring-1 ring-slate-700/80">
                  <Icon className="h-4 w-4 text-emerald-400" />
                </span>
                <div>
                  <p className="text-sm font-medium text-slate-100">
                    {itemTitle}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 text-xs text-slate-500">
          &copy; {new Date().getFullYear()} LedgerGuard. All rights reserved.
        </div>
      </aside>

      {/* Right form panel */}
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="w-full max-w-[420px]"
        >
          <div className="lg:hidden flex justify-center mb-8">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0b1220]">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
              </span>
              <span className="text-lg font-semibold tracking-tight text-slate-900">
                LedgerGuard
              </span>
            </Link>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm shadow-slate-200/60">
            <div className="mb-6 space-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {title}
              </h1>
              <p className="text-sm text-slate-500">{subtitle}</p>
            </div>

            {children}
          </div>

          <div className="mt-6 text-center text-sm text-slate-600">{footer}</div>
        </motion.div>
      </main>
    </div>
  );
}
