import type { RiskStatus } from "@/lib/ingestion";

export type ComplianceRunStatus =
  | "running"
  | "paused_hitl"
  | "completed"
  | "failed";

export type ComplianceSeverity = "low" | "medium" | "high";

export type ComplianceFlagStatus = "open" | "resolved" | "dismissed";

export type ReviewDecision = "approve" | "reject" | "escalate";

export interface ScanRequest {
  document_id?: string | null;
  include_already_scanned?: boolean;
}

export interface ScanTransactionResult {
  transaction_id: string;
  run_id: string;
  thread_id: string;
  status: ComplianceRunStatus;
  risk_status: RiskStatus;
  decision: string | null;
  llm_provider: string;
  confidence_score: number;
  flags_created: number;
  triggered_rules: string[];
}

export interface ScanResponse {
  scanned: number;
  auto_approved: number;
  flagged_paused: number;
  flags_created: number;
  run_ids: string[];
  results: ScanTransactionResult[];
}

export interface ComplianceRunItem {
  id: string;
  user_id: string;
  transaction_id: string;
  thread_id: string;
  status: ComplianceRunStatus;
  current_node: string;
  state_json: Record<string, unknown>;
  llm_provider: string;
  decision: string | null;
  decision_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface EnrichedFlagItem {
  id: string;
  transaction_id: string;
  rule_code: string;
  severity: ComplianceSeverity;
  reason: string;
  policy_citation: string | null;
  status: ComplianceFlagStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;

  // Linked transaction fields
  vendor_name: string;
  invoice_number: string | null;
  /** Exact decimal serialized as a two-decimal string by FastAPI. */
  amount: string;
  currency: string;
  transaction_date: string | null;
  risk_status: RiskStatus;

  // Linked compliance run enrichment
  run_id: string | null;
  run_status: ComplianceRunStatus | null;
  llm_provider: string | null;
  confidence_score: number | null;
  reasoning: string | null;
}

export interface ReviewFlagRequest {
  decision: ReviewDecision;
  note?: string | null;
}

export interface ReviewFlagResponse {
  flag_id: string;
  flag_status: ComplianceFlagStatus;
  transaction_id: string;
  risk_status: RiskStatus;
  run_id: string | null;
  run_status: ComplianceRunStatus | null;
  decision: string;
  note: string | null;
  remaining_open_flags: number;
  reviewed_by: string;
  reviewed_at: string;
  message: string;
}

export interface ListComplianceRunsParams {
  status?: ComplianceRunStatus | string;
}

export interface ListComplianceFlagsParams {
  status?: ComplianceFlagStatus | string;
  severity?: ComplianceSeverity | string;
}

export class ComplianceApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ComplianceApiError";
    this.status = status;
  }
}

export const COMPLIANCE_FLAG_STATUS_OPTIONS: ReadonlyArray<{
  value: ComplianceFlagStatus | "";
  label: string;
}> = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
  { value: "", label: "All Statuses" },
];

export const COMPLIANCE_SEVERITY_OPTIONS: ReadonlyArray<{
  value: ComplianceSeverity | "";
  label: string;
}> = [
  { value: "", label: "All Severities" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

export const COMPLIANCE_RUN_STATUS_OPTIONS: ReadonlyArray<{
  value: ComplianceRunStatus | "";
  label: string;
}> = [
  { value: "", label: "All Run Statuses" },
  { value: "paused_hitl", label: "Paused (HITL)" },
  { value: "completed", label: "Completed" },
  { value: "running", label: "Running" },
  { value: "failed", label: "Failed" },
];
