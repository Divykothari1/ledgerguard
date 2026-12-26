"use client";

import { motion } from "framer-motion";
import {
  AlertCircle,
  FileText,
  History,
  Loader2,
  ReceiptText,
  RefreshCw,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { AuditLogsTab } from "@/components/dashboard/audit-logs-tab";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { DocumentsTab } from "@/components/dashboard/documents-tab";
import { KpiRow } from "@/components/dashboard/kpi-row";
import { TransactionsTab } from "@/components/dashboard/transactions-tab";
import { UploadPanel } from "@/components/dashboard/upload-panel";
import { useAuth } from "@/lib/auth";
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

type ActiveTab = "transactions" | "documents" | "audit_logs";

const PAGE_LIMIT = 20;
const SUMMARY_BATCH_LIMIT = 200;

export default function DashboardPage() {
  const router = useRouter();
  const { user, isLoading: authLoading, isAuthenticated, logout } = useAuth();

  const [loggingOut, setLoggingOut] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("transactions");

  // Core datasets (live from PostgreSQL via FastAPI)
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [txItems, setTxItems] = useState<TransactionItem[]>([]);
  const [txTotal, setTxTotal] = useState(0);

  // KPI metrics computed across all user transactions
  const [kpiParsedCount, setKpiParsedCount] = useState(0);
  const [kpiPendingCount, setKpiPendingCount] = useState(0);
  const [kpiVolumes, setKpiVolumes] = useState<CurrencyTotal[]>([]);

  // Filters & pagination for Transactions tab
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [selectedRiskStatus, setSelectedRiskStatus] = useState<RiskStatus | "">(
    ""
  );
  const [txOffset, setTxOffset] = useState(0);

  // Loading & error states
  const [coreLoading, setCoreLoading] = useState(true);
  const [txLoading, setTxLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  const loadCoreAndKpis = useCallback(async () => {
    const [docs, logs, firstBatch] = await Promise.all([
      listDocuments(),
      listAuditLogs(),
      listTransactions({ limit: SUMMARY_BATCH_LIMIT, offset: 0 }),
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
    setKpiPendingCount(
      allTransactions.filter((t) => t.risk_status === "pending").length
    );
    setKpiVolumes(sumTransactionsByCurrency(allTransactions));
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
            err instanceof IngestionApiError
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

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    setDataError(null);
    try {
      await Promise.all([
        loadCoreAndKpis(),
        loadTransactionsPage(selectedDocumentId, selectedRiskStatus, txOffset),
      ]);
    } catch (err) {
      setDataError(
        err instanceof IngestionApiError
          ? err.message
          : "Failed to refresh workspace data."
      );
    } finally {
      setRefreshing(false);
    }
  }, [
    loadCoreAndKpis,
    loadTransactionsPage,
    selectedDocumentId,
    selectedRiskStatus,
    txOffset,
  ]);

  const handleUploaded = useCallback(async () => {
    setTxOffset(0);
    setDataError(null);
    await Promise.all([
      loadCoreAndKpis(),
      loadTransactionsPage(selectedDocumentId, selectedRiskStatus, 0),
    ]);
  }, [
    loadCoreAndKpis,
    loadTransactionsPage,
    selectedDocumentId,
    selectedRiskStatus,
  ]);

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
  }> = [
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
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
                Phase 2B &middot; Live Data Ingestion
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                Financial Ingestion Workspace
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Upload CSV ledgers and PDFs, inspect normalized transactions,
                and review your append-only audit trail from PostgreSQL.
              </p>
            </div>

            <button
              type="button"
              onClick={refreshAll}
              disabled={refreshing || coreLoading}
              className="inline-flex self-start sm:self-auto items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>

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
            pendingReviewCount={kpiPendingCount}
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
                {tabs.map(({ id, label, count, icon: Icon }) => {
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
                          active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {count.toLocaleString("en-IN")}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="p-4 sm:p-6">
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
