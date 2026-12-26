export type ServiceProbeStatus = "up" | "down" | "disabled";

export type OverallHealthStatus = "ok" | "degraded" | "error";

export type CacheHeaderStatus = "HIT" | "MISS" | "BYPASS";

export interface ServiceProbe {
  status: ServiceProbeStatus;
  latency_ms: number | null;
  error: string | null;
}

export interface SystemHealthResponse {
  status: OverallHealthStatus;
  version: string;
  phase: string;
  postgres: ServiceProbe;
  redis: ServiceProbe;
}
