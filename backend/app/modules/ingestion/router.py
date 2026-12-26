"""Protected FastAPI router for Phase 2A document/CSV ingestion APIs."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.models import User

from .models import AuditLog, Document, DocumentType, RiskStatus, Transaction
from .schemas import (
    AuditLogResponse,
    DocumentResponse,
    TransactionListResponse,
    TransactionResponse,
    UploadDocumentResponse,
)
from .service import handle_document_upload

router = APIRouter(prefix="/api/v1/ingestion", tags=["ingestion"])


@router.post(
    "/documents/upload",
    response_model=UploadDocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_document(
    file: UploadFile = File(...),
    doc_type: DocumentType = Form(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UploadDocumentResponse:
    document, parsed_count, message = await handle_document_upload(
        file=file,
        doc_type=doc_type,
        user_id=current_user.id,
        db=db,
    )
    return UploadDocumentResponse(
        document=DocumentResponse.model_validate(document),
        parsed_transactions_count=parsed_count,
        message=message,
    )


@router.get("/documents", response_model=list[DocumentResponse])
def list_documents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentResponse]:
    rows = (
        db.execute(
            select(Document)
            .where(Document.user_id == current_user.id)
            .order_by(Document.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [DocumentResponse.model_validate(row) for row in rows]


@router.get("/transactions", response_model=TransactionListResponse)
def list_transactions(
    document_id: uuid.UUID | None = Query(default=None),
    risk_status: RiskStatus | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TransactionListResponse:
    filters = [Transaction.user_id == current_user.id]
    if document_id is not None:
        filters.append(Transaction.document_id == document_id)
    if risk_status is not None:
        filters.append(Transaction.risk_status == risk_status)

    total = db.execute(
        select(func.count()).select_from(Transaction).where(*filters)
    ).scalar_one()

    rows = (
        db.execute(
            select(Transaction)
            .where(*filters)
            .order_by(Transaction.created_at.desc(), Transaction.id.asc())
            .limit(limit)
            .offset(offset)
        )
        .scalars()
        .all()
    )

    return TransactionListResponse(
        items=[TransactionResponse.model_validate(row) for row in rows],
        total=int(total),
        limit=limit,
        offset=offset,
    )


@router.get("/audit-logs", response_model=list[AuditLogResponse])
def list_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AuditLogResponse]:
    rows = (
        db.execute(
            select(AuditLog)
            .where(AuditLog.user_id == current_user.id)
            .order_by(AuditLog.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        .scalars()
        .all()
    )
    return [AuditLogResponse.model_validate(row) for row in rows]
