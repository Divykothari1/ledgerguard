"""Protected FastAPI router for Phase 3A compliance screening & HITL APIs."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db import get_db
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.ingestion.models import ComplianceSeverity, ComplianceStatus

from .models import ComplianceRunStatus
from .schemas import (
    ComplianceRunResponse,
    EnrichedFlagResponse,
    ReviewFlagRequest,
    ReviewFlagResponse,
    ScanRequest,
    ScanResponse,
)
from .service import (
    list_enriched_flags_for_user,
    list_runs_for_user,
    review_flag,
    scan_transactions,
)

router = APIRouter(prefix="/api/v1/compliance", tags=["compliance"])


@router.post("/scan", response_model=ScanResponse)
def run_scan(
    payload: ScanRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ScanResponse:
    req = payload or ScanRequest()
    return scan_transactions(
        db,
        user_id=current_user.id,
        document_id=req.document_id,
        include_already_scanned=req.include_already_scanned,
    )


@router.get("/runs", response_model=list[ComplianceRunResponse])
def list_runs(
    status: ComplianceRunStatus | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ComplianceRunResponse]:
    rows = list_runs_for_user(
        db,
        user_id=current_user.id,
        status_filter=status,
    )
    return [ComplianceRunResponse.model_validate(row) for row in rows]


@router.get("/flags", response_model=list[EnrichedFlagResponse])
def list_flags(
    status: ComplianceStatus | None = Query(default=None),
    severity: ComplianceSeverity | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[EnrichedFlagResponse]:
    return list_enriched_flags_for_user(
        db,
        user_id=current_user.id,
        status_filter=status,
        severity_filter=severity,
    )


@router.post("/flags/{flag_id}/review", response_model=ReviewFlagResponse)
def submit_flag_review(
    flag_id: uuid.UUID,
    payload: ReviewFlagRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewFlagResponse:
    return review_flag(
        db,
        user_id=current_user.id,
        flag_id=flag_id,
        decision=payload.decision,
        note=payload.note,
    )
