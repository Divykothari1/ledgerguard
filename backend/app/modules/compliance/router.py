"""Protected FastAPI router for Phase 3A compliance screening & HITL APIs."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.cache import invalidate_user_prefix, read_through_cache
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
    result = scan_transactions(
        db,
        user_id=current_user.id,
        document_id=req.document_id,
        include_already_scanned=req.include_already_scanned,
    )
    invalidate_user_prefix(current_user.id)
    return result


@router.get("/runs", response_model=list[ComplianceRunResponse])
def list_runs(
    response: Response,
    status: ComplianceRunStatus | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ComplianceRunResponse]:
    def _load() -> list[dict]:
        rows = list_runs_for_user(
            db,
            user_id=current_user.id,
            status_filter=status,
        )
        return [
            ComplianceRunResponse.model_validate(row).model_dump(mode="json")
            for row in rows
        ]

    return read_through_cache(
        response,
        user_id=current_user.id,
        resource="compliance_runs",
        params={"status": status.value if status else None},
        loader=_load,
    )


@router.get("/flags", response_model=list[EnrichedFlagResponse])
def list_flags(
    response: Response,
    status: ComplianceStatus | None = Query(default=None),
    severity: ComplianceSeverity | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[EnrichedFlagResponse]:
    def _load() -> list[dict]:
        items = list_enriched_flags_for_user(
            db,
            user_id=current_user.id,
            status_filter=status,
            severity_filter=severity,
        )
        return [item.model_dump(mode="json") for item in items]

    return read_through_cache(
        response,
        user_id=current_user.id,
        resource="compliance_flags",
        params={
            "status": status.value if status else None,
            "severity": severity.value if severity else None,
        },
        loader=_load,
    )


@router.post("/flags/{flag_id}/review", response_model=ReviewFlagResponse)
def submit_flag_review(
    flag_id: uuid.UUID,
    payload: ReviewFlagRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewFlagResponse:
    result = review_flag(
        db,
        user_id=current_user.id,
        flag_id=flag_id,
        decision=payload.decision,
        note=payload.note,
    )
    invalidate_user_prefix(current_user.id)
    return result
