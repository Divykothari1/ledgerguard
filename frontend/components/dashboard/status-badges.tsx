import type {
  ComplianceFlagStatus,
  ComplianceRunStatus,
  ComplianceSeverity,
} from "@/lib/compliance";
import type {
  AuditActorType,
  DocumentStatus,
  DocumentType,
  RiskStatus,
} from "@/lib/ingestion";

const RISK_STYLES: Record<RiskStatus, { label: string; className: string }> = {
  pending: {
    label: "Pending",
    className: "bg-amber-50 text-amber-700 ring-amber-200/80",
  },
  auto_approved: {
    label: "Auto-Approved",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
  },
  flagged: {
    label: "Flagged",
    className: "bg-red-50 text-red-700 ring-red-200/80",
  },
  approved: {
    label: "Approved",
    className: "bg-emerald-50 text-emerald-800 ring-emerald-300/80",
  },
  rejected: {
    label: "Rejected",
    className: "bg-slate-100 text-slate-700 ring-slate-300/80",
  },
};

const DOC_STATUS_STYLES: Record<
  DocumentStatus,
  { label: string; className: string }
> = {
  uploaded: {
    label: "Uploaded",
    className: "bg-sky-50 text-sky-700 ring-sky-200/80",
  },
  parsed: {
    label: "Parsed",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
  },
  failed: {
    label: "Failed",
    className: "bg-red-50 text-red-700 ring-red-200/80",
  },
};

const DOC_TYPE_STYLES: Record<
  DocumentType,
  { label: string; className: string }
> = {
  transactions_csv: {
    label: "Transactions CSV",
    className: "bg-slate-900 text-white ring-slate-900/10",
  },
  invoice_pdf: {
    label: "Invoice PDF",
    className: "bg-indigo-50 text-indigo-700 ring-indigo-200/80",
  },
  policy_pdf: {
    label: "Policy PDF",
    className: "bg-teal-50 text-teal-700 ring-teal-200/80",
  },
};

const ACTOR_STYLES: Record<
  AuditActorType,
  { label: string; className: string }
> = {
  user: {
    label: "user",
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  },
  agent: {
    label: "agent",
    className: "bg-violet-50 text-violet-700 ring-violet-200",
  },
  system: {
    label: "system",
    className: "bg-sky-50 text-sky-700 ring-sky-200",
  },
};

const SEVERITY_STYLES: Record<
  ComplianceSeverity,
  { label: string; className: string }
> = {
  high: {
    label: "High",
    className: "bg-rose-50 text-rose-700 ring-rose-200/90",
  },
  medium: {
    label: "Medium",
    className: "bg-amber-50 text-amber-700 ring-amber-200/90",
  },
  low: {
    label: "Low",
    className: "bg-sky-50 text-sky-700 ring-sky-200/90",
  },
};

const FLAG_STATUS_STYLES: Record<
  ComplianceFlagStatus,
  { label: string; className: string }
> = {
  open: {
    label: "Open",
    className: "bg-amber-50 text-amber-800 ring-amber-200/90",
  },
  resolved: {
    label: "Resolved",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200/90",
  },
  dismissed: {
    label: "Dismissed",
    className: "bg-slate-100 text-slate-600 ring-slate-200",
  },
};

const RUN_STATUS_STYLES: Record<
  ComplianceRunStatus,
  { label: string; className: string }
> = {
  running: {
    label: "Running",
    className: "bg-sky-50 text-sky-700 ring-sky-200/90",
  },
  paused_hitl: {
    label: "Paused (HITL)",
    className: "bg-amber-50 text-amber-800 ring-amber-300/90",
  },
  completed: {
    label: "Completed",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200/90",
  },
  failed: {
    label: "Failed",
    className: "bg-red-50 text-red-700 ring-red-200/90",
  },
};

function Badge({ label, className }: { label: string; className: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      {label}
    </span>
  );
}

export function RiskStatusBadge({ status }: { status: RiskStatus }) {
  const style = RISK_STYLES[status] ?? {
    label: status,
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return <Badge label={style.label} className={style.className} />;
}

export function DocumentStatusBadge({ status }: { status: DocumentStatus }) {
  const style = DOC_STATUS_STYLES[status] ?? {
    label: status,
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return <Badge label={style.label} className={style.className} />;
}

export function DocumentTypeBadge({ docType }: { docType: DocumentType }) {
  const style = DOC_TYPE_STYLES[docType] ?? {
    label: docType,
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return <Badge label={style.label} className={style.className} />;
}

export function ActorTypeBadge({ actorType }: { actorType: AuditActorType }) {
  const style = ACTOR_STYLES[actorType] ?? {
    label: actorType,
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return <Badge label={style.label} className={style.className} />;
}

export function SeverityBadge({ severity }: { severity: ComplianceSeverity }) {
  const style = SEVERITY_STYLES[severity] ?? {
    label: severity,
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return <Badge label={style.label} className={style.className} />;
}

export function FlagStatusBadge({ status }: { status: ComplianceFlagStatus }) {
  const style = FLAG_STATUS_STYLES[status] ?? {
    label: status,
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return <Badge label={style.label} className={style.className} />;
}

export function RunStatusBadge({ status }: { status: ComplianceRunStatus }) {
  const style = RUN_STATUS_STYLES[status] ?? {
    label: status,
    className: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return <Badge label={style.label} className={style.className} />;
}

export function RuleCodeBadge({ ruleCode }: { ruleCode: string }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md bg-[#0b1220] px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-300 ring-1 ring-inset ring-slate-800">
      {ruleCode}
    </span>
  );
}

export function LlmProviderBadge({ provider }: { provider: string }) {
  const lower = provider.toLowerCase();
  const className =
    lower === "openrouter"
      ? "bg-indigo-50 text-indigo-700 ring-indigo-200/80"
      : lower === "gemini"
      ? "bg-blue-50 text-blue-700 ring-blue-200/80"
      : "bg-slate-100 text-slate-600 ring-slate-200";
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ring-1 ring-inset ${className}`}
    >
      {provider}
    </span>
  );
}

export function ActionBadge({ action }: { action: string }) {
  const className =
    action === "compliance_flagged_paused"
      ? "bg-rose-50 text-rose-700 ring-rose-200/80"
      : action === "compliance_auto_approved"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200/80"
      : action === "flag_reviewed"
      ? "bg-indigo-50 text-indigo-700 ring-indigo-200/80"
      : action.includes("failed")
      ? "bg-red-50 text-red-700 ring-red-200/80"
      : action.includes("parsed")
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200/80"
      : action.includes("uploaded")
      ? "bg-sky-50 text-sky-700 ring-sky-200/80"
      : "bg-slate-100 text-slate-700 ring-slate-200";
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-xs font-medium ring-1 ring-inset ${className}`}
    >
      {action}
    </span>
  );
}
