"""Pydantic v2 request and response schemas for Phase 3A compliance APIs."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer

from app.modules.ingestion.models import (
    ComplianceSeverity,
    ComplianceStatus,
    RiskStatus,
)

from .models import ComplianceRunStatus


class ScanRequest(BaseModel):
    document_id: uuid.UUID | None = None
    include_already_scanned: bool = False


class ScanTransactionResult(BaseModel):
    transaction_id: uuid.UUID
    run_id: uuid.UUID
    thread_id: str
    status: ComplianceRunStatus
    risk_status: RiskStatus
    decision: str | None
    llm_provider: str
    confidence_score: float
    flags_created: int
    triggered_rules: list[str]


class ScanResponse(BaseModel):
    scanned: int
    auto_approved: int
    flagged_paused: int
    flags_created: int
    run_ids: list[uuid.UUID]
    results: list[ScanTransactionResult]


class ComplianceRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    transaction_id: uuid.UUID
    thread_id: str
    status: ComplianceRunStatus
    current_node: str
    state_json: dict[str, Any]
    llm_provider: str
    decision: str | None
    decision_note: str | None
    created_at: datetime
    updated_at: datetime


class EnrichedFlagResponse(BaseModel):
    id: uuid.UUID
    transaction_id: uuid.UUID
    rule_code: str
    severity: ComplianceSeverity
    reason: str
    policy_citation: str | None
    status: ComplianceStatus
    reviewed_by: uuid.UUID | None
    reviewed_at: datetime | None
    created_at: datetime

    # Linked transaction fields
    vendor_name: str
    invoice_number: str | None
    amount: Decimal
    currency: str
    transaction_date: date | None
    risk_status: RiskStatus

    # Linked compliance run enrichment
    run_id: uuid.UUID | None
    run_status: ComplianceRunStatus | None
    llm_provider: str | None
    confidence_score: float | None
    reasoning: str | None

    @field_serializer("amount")
    def serialize_amount(self, value: Decimal) -> str:
        return f"{value:.2f}"


class ReviewFlagRequest(BaseModel):
    decision: Literal["approve", "reject", "escalate"]
    note: str | None = Field(default=None, max_length=2000)


class ReviewFlagResponse(BaseModel):
    flag_id: uuid.UUID
    flag_status: ComplianceStatus
    transaction_id: uuid.UUID
    risk_status: RiskStatus
    run_id: uuid.UUID | None
    run_status: ComplianceRunStatus | None
    decision: str
    note: str | None
    remaining_open_flags: int
    reviewed_by: uuid.UUID
    reviewed_at: datetime
    message: str
