"use client";

import { motion } from "framer-motion";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  FileText,
  History,
  Loader2,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { AgentRunsTab } from "@/components/dashboard/agent-runs-tab";
import { AuditLogsTab } from "@/components/dashboard/audit-logs-tab";
import { CacheStatusPill } from "@/components/dashboard/cache-status-pill";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { DocumentsTab } from "@/components/dashboard/documents-tab";
import { KpiRow } from "@/components/dashboard/kpi-row";
import { ReviewQueueTab } from "@/components/dashboard/review-queue-tab";
import { SystemHealthPill } from "@/components/dashboard/system-health-pill";
import { TransactionsTab } from "@/components/dashboard/transactions-tab";
import { UploadPanel } from "@/components/dashboard/upload-panel";
import { useAuth } from "@/lib/auth";
import {
  ComplianceApiError,
  listComplianceFlags,
  listComplianceRuns,
  reviewComplianceFlag,
  runComplianceScan,
  type ComplianceFlagStatus,
  type ComplianceRunItem,
  type ComplianceRunStatus,
  type ComplianceSeverity,
  type EnrichedFlagItem,
  type ReviewDecision,
  type ReviewFlagResponse,
} from "@/lib/compliance";
import {
  IngestionApiError,
  listAuditLogs,
  listDocuments,
  listTransactions,
  sumTransactionsByCurrency,
  type AuditLogItem,
  type CurrencyTotal,
  type DocumentItem,
  type RiskStatus,
  type TransactionItem,
} from "@/lib/ingestion";
import {
  fetchSystemHealth,
  getLastCacheStatus,
  subscribeCacheStatus,
  type CacheHeaderStatus,
  type SystemHealthResponse,
} from "@/lib/system";

type ActiveTab =
  | "review_queue"
  | "agent_runs"
  | "transactions"
  | "documents"
  | "audit_logs";

const PAGE_LIMIT = 20;
const SUMMARY_BATCH_LIMIT = 200;

interface ScanBannerState {
  kind: "success" | "info" | "error";
  title: string;
  detail: string;
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, isLoading: authLoading, isAuthenticated, logout } = useAuth();

  const [loggingOut, setLoggingOut] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("review_queue");

  // Core datasets (live from PostgreSQL via FastAPI)
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [txItems, setTxItems] = useState<TransactionItem[]>([]);
  const [txTotal, setTxTotal] = useState(0);

  // Compliance datasets
  const [flags, setFlags] = useState<EnrichedFlagItem[]>([]);
  const [runs, setRuns] = useState<ComplianceRunItem[]>([]);
  const [openFlagsCount, setOpenFlagsCount] = useState(0);
  const [totalRunsCount, setTotalRunsCount] = useState(0);
  const [pausedRunsCount, setPausedRunsCount] = useState(0);

  // KPI metrics computed across all user transactions
  const [kpiParsedCount, setKpiParsedCount] = useState(0);
  const [kpiAutoApprovedCount, setKpiAutoApprovedCount] = useState(0);
  const [kpiVolumes, setKpiVolumes] = useState<CurrencyTotal[]>([]);

  // Filters & pagination for Transactions tab
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [selectedRiskStatus, setSelectedRiskStatus] = useState<RiskStatus | "">(
    ""
  );
  const [txOffset, setTxOffset] = useState(0);

  // Filters for Review Queue & Agent Runs tabs
  const [flagStatusFilter, setFlagStatusFilter] = useState<
    ComplianceFlagStatus | ""
  >("open");
  const [flagSeverityFilter, setFlagSeverityFilter] = useState<
    ComplianceSeverity | ""
  >("");
  const [runStatusFilter, setRunStatusFilter] = useState<
    ComplianceRunStatus | ""
  >("");

  // Loading, action & error states
  const [coreLoading, setCoreLoading] = useState(true);
  const [txLoading, setTxLoading] = useState(true);
  const [flagsLoading, setFlagsLoading] = useState(true);
  const [runsLoading, setRunsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanBanner, setScanBanner] = useState<ScanBannerState | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);

  // System health & X-Cache observability
  const [systemHealth, setSystemHealth] = useState<SystemHealthResponse | null>(
    null
  );
  const [healthLoading, setHealthLoading] = useState(true);
  const [cacheStatus, setCacheStatus] = useState<CacheHeaderStatus | null>(null);

  useEffect(() => {
    setCacheStatus(getLastCacheStatus());
    return subscribeCacheStatus(setCacheStatus);
  }, []);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const result = await fetchSystemHealth();
      setSystemHealth(result);
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  const loadCoreAndKpis = useCallback(async () => {
    const [docs, logs, firstBatch, allOpenFlags, allRuns] = await Promise.all([
      listDocuments(),
      listAuditLogs(),
      listTransactions({ limit: SUMMARY_BATCH_LIMIT, offset: 0 }),
      listComplianceFlags({ status: "open" }),
      listComplianceRuns(),
    ]);

    let allTransactions = firstBatch.items;
    if (firstBatch.total > firstBatch.items.length) {
      const remainingOffsets: number[] = [];
      for (
        let next = SUMMARY_BATCH_LIMIT;
        next < firstBatch.total;
        next += SUMMARY_BATCH_LIMIT
      ) {
        remainingOffsets.push(next);
      }
      const rest = await Promise.all(
        remainingOffsets.map((nextOffset) =>
          listTransactions({ limit: SUMMARY_BATCH_LIMIT, offset: nextOffset })
        )
      );
      allTransactions = allTransactions.concat(...rest.map((r) => r.items));
    }

    setDocuments(docs);
    setAuditLogs(logs);
    setKpiParsedCount(firstBatch.total);
    setKpiAutoApprovedCount(
      allTransactions.filter((t) => t.risk_status === "auto_approved").length
    );
    setKpiVolumes(sumTransactionsByCurrency(allTransactions));
    setOpenFlagsCount(allOpenFlags.length);
    setTotalRunsCount(allRuns.length);
    setPausedRunsCount(
      allRuns.filter((r) => r.status === "paused_hitl").length
    );
  }, []);

  const loadTransactionsPage = useCallback(
    async (documentId: string, riskStatus: RiskStatus | "", offset: number) => {
      const res = await listTransactions({
        document_id: documentId || undefined,
        risk_status: riskStatus || undefined,
        limit: PAGE_LIMIT,
        offset,
      });
      setTxItems(res.items);
      setTxTotal(res.total);
    },
    []
  );

  const loadFlagsList = useCallback(
    async (
      statusFilter: ComplianceFlagStatus | "",
      severityFilter: ComplianceSeverity | ""
    ) => {
      const res = await listComplianceFlags({
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
      });
      setFlags(res);
    },
    []
  );

  const loadRunsList = useCallback(
    async (statusFilter: ComplianceRunStatus | "") => {
      const res = await listComplianceRuns({
        status: statusFilter || undefined,
      });
      setRuns(res);
    },
    []
  );

  // Initial load once authenticated
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    let cancelled = false;

    (async () => {
      setCoreLoading(true);
      setDataError(null);
      try {
        await loadCoreAndKpis();
      } catch (err) {
        if (!cancelled) {
          setDataError(
            err instanceof IngestionApiError ||
              err instanceof ComplianceApiError
              ? err.message
              : "Failed to load dashboard data from the API."
          );
        }
      } finally {
        if (!cancelled) setCoreLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, loadCoreAndKpis]);

  // Reload transactions page when filters/pagination change
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    let cancelled = false;

    (async () => {
      setTxLoading(true);
      try {
        await loadTransactionsPage(
          selectedDocumentId,
          selectedRiskStatus,
          txOffset
        );
      } catch (err) {
        if (!cancelled) {
          setDataError(
            err instanceof IngestionApiError
              ? err.message
              : "Failed to load transactions."
          );
        }
      } finally {
        if (!cancelled) setTxLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authLoading,
    isAuthenticated,
    selectedDocumentId,
    selectedRiskStatus,
    txOffset,
    loadTransactionsPage,
  ]);

  // Reload flags when status/severity filters change
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    let cancelled = false;

    (async () => {
      setFlagsLoading(true);
      try {
        await loadFlagsList(flagStatusFilter, flagSeverityFilter);
      } catch (err) {
        if (!cancelled) {
          setDataError(
            err instanceof ComplianceApiError
              ? err.message
              : "Failed to load compliance review flags."
          );
        }
      } finally {
        if (!cancelled) setFlagsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authLoading,
    isAuthenticated,
    flagStatusFilter,
    flagSeverityFilter,
    loadFlagsList,
  ]);

  // Reload agent runs when status filter changes
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    let cancelled = false;

    (async () => {
      setRunsLoading(true);
      try {
        await loadRunsList(runStatusFilter);
      } catch (err) {
        if (!cancelled) {
          setDataError(
            err instanceof ComplianceApiError
              ? err.message
              : "Failed to load compliance agent runs."
          );
        }
      } finally {
        if (!cancelled) setRunsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, runStatusFilter, loadRunsList]);

  const refreshEverything = useCallback(
    async (overrideTxOffset?: number) => {
      const targetOffset =
        typeof overrideTxOffset === "number" ? overrideTxOffset : txOffset;
      await Promise.all([
        loadCoreAndKpis(),
        loadTransactionsPage(selectedDocumentId, selectedRiskStatus, targetOffset),
        loadFlagsList(flagStatusFilter, flagSeverityFilter),
        loadRunsList(runStatusFilter),
      ]);
    },
    [
      loadCoreAndKpis,
      loadTransactionsPage,
      loadFlagsList,
      loadRunsList,
      selectedDocumentId,
      selectedRiskStatus,
      txOffset,
      flagStatusFilter,
      flagSeverityFilter,
      runStatusFilter,
    ]
  );

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true);
    setDataError(null);
    try {
      await Promise.all([refreshEverything(), loadHealth()]);
    } catch (err) {
      setDataError(
        err instanceof IngestionApiError || err instanceof ComplianceApiError
          ? err.message
          : "Failed to refresh workspace data."
      );
    } finally {
      setRefreshing(false);
    }
  }, [refreshEverything, loadHealth]);

  const handleUploaded = useCallback(async () => {
    setTxOffset(0);
    setDataError(null);
    await refreshEverything(0);
  }, [refreshEverything]);

  const handleRunScan = useCallback(async () => {
    setScanning(true);
    setScanBanner(null);
    setDataError(null);
    try {
      const res = await runComplianceScan({});
      if (res.scanned === 0) {
        setScanBanner({
          kind: "info",
          title: "No pending transactions to scan",
          detail:
            "All existing transactions have already been evaluated. Upload a new Transactions CSV to screen fresh rows.",
        });
      } else {
        setScanBanner({
          kind: "success",
          title: `Scanned ${res.scanned} transaction${res.scanned === 1 ? "" : "s"}`,
          detail: `${res.auto_approved} auto-approved, ${res.flagged_paused} flagged & paused, ${res.flags_created} flag${res.flags_created === 1 ? "" : "s"} created.`,
        });
      }
      await refreshEverything();
    } catch (err) {
      setScanBanner({
        kind: "error",
        title:
          err instanceof ComplianceApiError
            ? err.status === 429
              ? "Rate limit reached (HTTP 429)"
              : `Compliance scan failed (HTTP ${err.status})`
            : "Compliance scan failed",
        detail:
          err instanceof ComplianceApiError
            ? err.message
            : "Could not complete the LangGraph compliance scan.",
      });
    } finally {
      setScanning(false);
    }
  }, [refreshEverything]);

  const handleSubmitReview = useCallback(
    async (
      flagId: string,
      decision: ReviewDecision,
      note: string | null
    ): Promise<ReviewFlagResponse> => {
      const result = await reviewComplianceFlag(flagId, { decision, note });
      await refreshEverything();
      return result;
    },
    [refreshEverything]
  );

  function handleDocumentFilterChange(docId: string) {
    setSelectedDocumentId(docId);
    setTxOffset(0);
  }

  function handleRiskStatusFilterChange(status: RiskStatus | "") {
    setSelectedRiskStatus(status);
    setTxOffset(0);
  }

  function handleViewDocumentTransactions(docId: string) {
    setSelectedDocumentId(docId);
    setSelectedRiskStatus("");
    setTxOffset(0);
    setActiveTab("transactions");
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      router.replace("/login");
    } finally {
      setLoggingOut(false);
    }
  }

  if (authLoading || !user) {
    return (
      <main className="min-h-screen bg-[#f6f8fb] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
          <span>Verifying session...</span>
        </div>
      </main>
    );
  }

  const tabs: Array<{
    id: ActiveTab;
    label: string;
    count: number;
    icon: typeof ReceiptText;
    highlight?: boolean;
    subCount?: string;
  }> = [
    {
      id: "review_queue",
      label: "Review Queue",
      count: openFlagsCount,
      icon: ShieldAlert,
      highlight: openFlagsCount > 0,
    },
    {
      id: "agent_runs",
      label: "Agent Runs",
      count: totalRunsCount,
      icon: Bot,
      subCount: pausedRunsCount > 0 ? `${pausedRunsCount} paused` : undefined,
    },
    {
      id: "transactions",
      label: "Transactions",
      count: kpiParsedCount,
      icon: ReceiptText,
    },
    {
      id: "documents",
      label: "Documents",
      count: documents.length,
      icon: FileText,
    },
    {
      id: "audit_logs",
      label: "Audit Logs",
      count: auditLogs.length,
      icon: History,
    },
  ];

  return (
    <div className="min-h-screen bg-[#f6f8fb]">
      <DashboardHeader
        user={user}
        loggingOut={loggingOut}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          className="space-y-6"
        >
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
                Phase 4 &middot; Hardened Compliance Platform
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                Financial Compliance Copilot
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Run deterministic + LangGraph compliance checks, review paused
                HITL flags, and monitor live API, database, and cache health.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
              <SystemHealthPill health={systemHealth} loading={healthLoading} />
              <CacheStatusPill status={cacheStatus} />

              <button
                type="button"
                onClick={handleRunScan}
                disabled={scanning || coreLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {scanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{scanning ? "Scanning..." : "Run Compliance Scan"}</span>
              </button>

              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={refreshing || coreLoading || scanning}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {scanBanner && (
            <div
              role={scanBanner.kind === "error" ? "alert" : "status"}
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                scanBanner.kind === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : scanBanner.kind === "info"
                  ? "border-sky-200 bg-sky-50 text-sky-900"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {scanBanner.kind === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : scanBanner.kind === "info" ? (
                  <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-sky-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                )}
                <div className="min-w-0">
                  <p className="font-medium">{scanBanner.title}</p>
                  <p className="text-xs opacity-90 mt-0.5">{scanBanner.detail}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setScanBanner(null)}
                aria-label="Dismiss scan result"
                className="shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {dataError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{dataError}</span>
            </div>
          )}

          <KpiRow
            uploadedDocumentsCount={documents.length}
            parsedTransactionsCount={kpiParsedCount}
            autoApprovedCount={kpiAutoApprovedCount}
            openFlagsCount={openFlagsCount}
            pausedRunsCount={pausedRunsCount}
            volumeTotals={kpiVolumes}
            loading={coreLoading}
          />

          <UploadPanel onUploaded={handleUploaded} />

          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="border-b border-slate-200 px-4 sm:px-6 overflow-x-auto">
              <nav
                aria-label="Workspace views"
                className="flex items-center gap-1 -mb-px min-w-max"
              >
                {tabs.map(({ id, label, count, icon: Icon, highlight, subCount }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`inline-flex items-center gap-2 border-b-2 px-4 py-3.5 text-sm font-medium transition ${
                        active
                          ? "border-emerald-600 text-emerald-700"
                          : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                          highlight
                            ? "bg-rose-100 text-rose-700"
                            : active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {count.toLocaleString("en-IN")}
                      </span>
                      {subCount && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 tabular-nums">
                          {subCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="p-4 sm:p-6">
              {activeTab === "review_queue" && (
                <ReviewQueueTab
                  flags={flags}
                  statusFilter={flagStatusFilter}
                  severityFilter={flagSeverityFilter}
                  loading={flagsLoading}
                  onStatusFilterChange={setFlagStatusFilter}
                  onSeverityFilterChange={setFlagSeverityFilter}
                  onSubmitReview={handleSubmitReview}
                />
              )}

              {activeTab === "agent_runs" && (
                <AgentRunsTab
                  runs={runs}
                  statusFilter={runStatusFilter}
                  loading={runsLoading}
                  onStatusFilterChange={setRunStatusFilter}
                />
              )}

              {activeTab === "transactions" && (
                <TransactionsTab
                  items={txItems}
                  total={txTotal}
                  limit={PAGE_LIMIT}
                  offset={txOffset}
                  documents={documents}
                  selectedDocumentId={selectedDocumentId}
                  selectedRiskStatus={selectedRiskStatus}
                  loading={txLoading}
                  onDocumentFilterChange={handleDocumentFilterChange}
                  onRiskStatusFilterChange={handleRiskStatusFilterChange}
                  onPageChange={setTxOffset}
                />
              )}

              {activeTab === "documents" && (
                <DocumentsTab
                  documents={documents}
                  loading={coreLoading}
                  onViewTransactions={handleViewDocumentTransactions}
                />
              )}

              {activeTab === "audit_logs" && (
                <AuditLogsTab logs={auditLogs} loading={coreLoading} />
              )}
            </div>
          </section>
        </motion.div>
      </main>
    </div>
  );
}
