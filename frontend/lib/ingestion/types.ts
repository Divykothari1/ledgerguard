export type DocumentType = "transactions_csv" | "invoice_pdf" | "policy_pdf";

export type DocumentStatus = "uploaded" | "parsed" | "failed";

export type RiskStatus =
  | "pending"
  | "auto_approved"
  | "flagged"
  | "approved"
  | "rejected";

export type AuditActorType = "user" | "agent" | "system";

export interface DocumentItem {
  id: string;
  user_id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  doc_type: DocumentType;
  file_size_bytes: number;
  file_hash: string;
  status: DocumentStatus;
  row_count: number | null;
  error_message: string | null;
  created_at: string;
}

export interface TransactionItem {
  id: string;
  document_id: string;
  user_id: string;
  transaction_date: string | null;
  vendor_name: string;
  invoice_number: string | null;
  description: string | null;
  /** Exact decimal serialized as a two-decimal string by FastAPI, e.g. "142750.50". */
  amount: string;
  currency: string;
  category: string | null;
  risk_status: RiskStatus;
  raw_row_json: Record<string, unknown> | null;
  created_at: string;
}

export interface TransactionListResponse {
  items: TransactionItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuditLogItem {
  id: string;
  user_id: string | null;
  actor_type: AuditActorType;
  entity_type: string;
  entity_id: string | null;
  action: string;
  metadata_json: Record<string, unknown> | null;
  created_at: string;
}

export interface UploadDocumentResponse {
  document: DocumentItem;
  parsed_transactions_count: number;
  message: string;
}

export interface ListTransactionsParams {
  document_id?: string;
  risk_status?: RiskStatus | string;
  limit?: number;
  offset?: number;
}

export class IngestionApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "IngestionApiError";
    this.status = status;
  }
}

export const DOCUMENT_TYPE_OPTIONS: ReadonlyArray<{
  value: DocumentType;
  label: string;
  extension: ".csv" | ".pdf";
  accept: string;
}> = [
  {
    value: "transactions_csv",
    label: "Transactions CSV",
    extension: ".csv",
    accept: ".csv,text/csv",
  },
  {
    value: "invoice_pdf",
    label: "Invoice PDF",
    extension: ".pdf",
    accept: ".pdf,application/pdf",
  },
  {
    value: "policy_pdf",
    label: "Policy PDF",
    extension: ".pdf",
    accept: ".pdf,application/pdf",
  },
];

export const RISK_STATUS_OPTIONS: ReadonlyArray<{
  value: RiskStatus;
  label: string;
}> = [
  { value: "pending", label: "Pending" },
  { value: "auto_approved", label: "Auto-Approved" },
  { value: "flagged", label: "Flagged" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];
