import type { CacheHeaderStatus, SystemHealthResponse } from "./types";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

let lastCacheStatus: CacheHeaderStatus | null = null;
const cacheListeners = new Set<(status: CacheHeaderStatus | null) => void>();

export function recordCacheStatusFromHeader(raw: string | null): void {
  if (!raw) return;
  const normalized = raw.trim().toUpperCase();
  if (
    normalized !== "HIT" &&
    normalized !== "MISS" &&
    normalized !== "BYPASS"
  ) {
    return;
  }
  lastCacheStatus = normalized;
  for (const listener of cacheListeners) {
    listener(normalized);
  }
}

export function getLastCacheStatus(): CacheHeaderStatus | null {
  return lastCacheStatus;
}

export function subscribeCacheStatus(
  listener: (status: CacheHeaderStatus | null) => void
): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

/**
 * Call unauthenticated GET /api/v1/health. Handles HTTP 503 JSON payloads and
 * network outages cleanly so the UI can always render a truthful status pill.
 */
export async function fetchSystemHealth(): Promise<SystemHealthResponse> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/health`, {
      method: "GET",
      cache: "no-store",
    });

    const data = (await response.json()) as Partial<SystemHealthResponse>;
    if (
      data &&
      (data.status === "ok" ||
        data.status === "degraded" ||
        data.status === "error") &&
      data.postgres &&
      data.redis
    ) {
      return {
        status: data.status,
        version: data.version ?? "—",
        phase: data.phase ?? "—",
        postgres: data.postgres,
        redis: data.redis,
      };
    }

    throw new Error(`Unexpected health response (${response.status}).`);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Backend API is unreachable.";
    return {
      status: "error",
      version: "—",
      phase: "—",
      postgres: { status: "down", latency_ms: null, error: message },
      redis: { status: "down", latency_ms: null, error: message },
    };
  }
}
