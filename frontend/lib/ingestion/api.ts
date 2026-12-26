import { authorizedFetch } from "@/lib/auth/api";

import {
  IngestionApiError,
  type AuditLogItem,
  type DocumentItem,
  type DocumentType,
  type ListTransactionsParams,
  type TransactionListResponse,
  type UploadDocumentResponse,
} from "./types";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

const INGESTION_PREFIX = `${API_BASE_URL}/api/v1/ingestion`;

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      detail?: string | Array<{ msg?: string }>;
    };
    if (typeof body.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
    if (Array.isArray(body.detail) && body.detail.length > 0) {
      const first = body.detail[0]?.msg;
      if (first) return first;
    }
  } catch {
    // Fallback below when body isn't JSON.
  }
  return `Request failed with status ${response.status}.`;
}

export async function uploadDocument(
  file: File,
  docType: DocumentType
): Promise<UploadDocumentResponse> {
  const formData = new FormData();
  formData.append("doc_type", docType);
  formData.append("file", file);

  const response = await authorizedFetch(`${INGESTION_PREFIX}/documents/upload`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new IngestionApiError(
      await parseErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as UploadDocumentResponse;
}

export async function listDocuments(): Promise<DocumentItem[]> {
  const response = await authorizedFetch(`${INGESTION_PREFIX}/documents`, {
    method: "GET",
  });

  if (!response.ok) {
    throw new IngestionApiError(
      await parseErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as DocumentItem[];
}

export async function listTransactions(
  params?: ListTransactionsParams
): Promise<TransactionListResponse> {
  const search = new URLSearchParams();
  if (params?.document_id) search.set("document_id", params.document_id);
  if (params?.risk_status) search.set("risk_status", params.risk_status);
  if (typeof params?.limit === "number") search.set("limit", String(params.limit));
  if (typeof params?.offset === "number") {
    search.set("offset", String(params.offset));
  }

  const query = search.toString();
  const url = `${INGESTION_PREFIX}/transactions${query ? `?${query}` : ""}`;

  const response = await authorizedFetch(url, { method: "GET" });
  if (!response.ok) {
    throw new IngestionApiError(
      await parseErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as TransactionListResponse;
}

export async function listAuditLogs(): Promise<AuditLogItem[]> {
  const response = await authorizedFetch(`${INGESTION_PREFIX}/audit-logs`, {
    method: "GET",
  });

  if (!response.ok) {
    throw new IngestionApiError(
      await parseErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as AuditLogItem[];
}
