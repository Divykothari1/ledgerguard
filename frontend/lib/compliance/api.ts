import { authorizedFetch, parseApiErrorMessage } from "@/lib/auth/api";
import { recordCacheStatusFromHeader } from "@/lib/system";

import {
  ComplianceApiError,
  type ComplianceRunItem,
  type EnrichedFlagItem,
  type ListComplianceFlagsParams,
  type ListComplianceRunsParams,
  type ReviewFlagRequest,
  type ReviewFlagResponse,
  type ScanRequest,
  type ScanResponse,
} from "./types";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

const COMPLIANCE_PREFIX = `${API_BASE_URL}/api/v1/compliance`;

export async function runComplianceScan(
  payload?: ScanRequest
): Promise<ScanResponse> {
  const response = await authorizedFetch(`${COMPLIANCE_PREFIX}/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });

  if (!response.ok) {
    throw new ComplianceApiError(
      await parseApiErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as ScanResponse;
}

export async function listComplianceRuns(
  params?: ListComplianceRunsParams
): Promise<ComplianceRunItem[]> {
  const search = new URLSearchParams();
  if (params?.status) search.set("status", params.status);

  const query = search.toString();
  const url = `${COMPLIANCE_PREFIX}/runs${query ? `?${query}` : ""}`;

  const response = await authorizedFetch(url, { method: "GET" });
  recordCacheStatusFromHeader(response.headers.get("X-Cache"));

  if (!response.ok) {
    throw new ComplianceApiError(
      await parseApiErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as ComplianceRunItem[];
}

export async function listComplianceFlags(
  params?: ListComplianceFlagsParams
): Promise<EnrichedFlagItem[]> {
  const search = new URLSearchParams();
  if (params?.status) search.set("status", params.status);
  if (params?.severity) search.set("severity", params.severity);

  const query = search.toString();
  const url = `${COMPLIANCE_PREFIX}/flags${query ? `?${query}` : ""}`;

  const response = await authorizedFetch(url, { method: "GET" });
  recordCacheStatusFromHeader(response.headers.get("X-Cache"));

  if (!response.ok) {
    throw new ComplianceApiError(
      await parseApiErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as EnrichedFlagItem[];
}

export async function reviewComplianceFlag(
  flagId: string,
  payload: ReviewFlagRequest
): Promise<ReviewFlagResponse> {
  const response = await authorizedFetch(
    `${COMPLIANCE_PREFIX}/flags/${encodeURIComponent(flagId)}/review`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );

  if (!response.ok) {
    throw new ComplianceApiError(
      await parseApiErrorMessage(response),
      response.status
    );
  }

  return (await response.json()) as ReviewFlagResponse;
}
