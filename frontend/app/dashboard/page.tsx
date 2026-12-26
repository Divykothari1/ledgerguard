"use client";

import { motion } from "framer-motion";
import {
  BadgeCheck,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useAuth } from "@/lib/auth";

export default function DashboardPage() {
  const router = useRouter();
  const { user, isLoading, isAuthenticated, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      router.replace("/login");
    } finally {
      setLoggingOut(false);
    }
  }

  if (isLoading || !user) {
    return (
      <main className="min-h-screen bg-[#f6f8fb] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
          <span>Verifying session...</span>
        </div>
      </main>
    );
  }

  const profileFields = [
    { label: "Full name", value: user.full_name, icon: UserIcon },
    { label: "Email address", value: user.email, icon: Mail },
    { label: "Role", value: user.role, icon: BadgeCheck },
    { label: "Auth provider", value: user.auth_provider, icon: KeyRound },
  ];

  return (
    <div className="min-h-screen bg-[#f6f8fb]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0b1220]">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </span>
            <span className="text-base font-semibold tracking-tight text-slate-900">
              LedgerGuard
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loggingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            <span>Logout</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-12">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          className="space-y-8"
        >
          <div className="space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-700">
              Protected Dashboard
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
              Welcome, {user.full_name}
            </h1>
            <p className="text-sm text-slate-500">
              Phase 1 authentication is active. Your session is backed by a
              short-lived access token and a revocable refresh token in Postgres.
            </p>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/50">
            <h2 className="text-sm font-semibold text-slate-900 mb-5">
              Authenticated Account Details
            </h2>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {profileFields.map(({ label, value, icon: Icon }) => (
                <div
                  key={label}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 flex items-start gap-3"
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200">
                    <Icon className="h-4 w-4 text-emerald-600" />
                  </span>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">
                      {label}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-slate-900 break-all">
                      {value}
                    </dd>
                  </div>
                </div>
              ))}
            </dl>
          </section>
        </motion.div>
      </main>
    </div>
  );
}
