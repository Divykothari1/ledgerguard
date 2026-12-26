"""Pydantic v2 response schemas for ingestion endpoints."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, field_serializer

from .models import AuditActorType, DocumentStatus, DocumentType, RiskStatus


class DocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    original_filename: str
    stored_filename: str
    mime_type: str
    doc_type: DocumentType
    file_size_bytes: int
    file_hash: str
    status: DocumentStatus
    row_count: int | None
    error_message: str | None
    created_at: datetime


class TransactionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    user_id: uuid.UUID
    transaction_date: date | None
    vendor_name: str
    invoice_number: str | None
    description: str | None
    amount: Decimal
    currency: str
    category: str | None
    risk_status: RiskStatus
    raw_row_json: dict[str, Any] | None
    created_at: datetime

    @field_serializer("amount")
    def serialize_amount(self, value: Decimal) -> str:
        # Preserve exact decimal representation as a string for JSON consumers.
        return f"{value:.2f}"


class TransactionListResponse(BaseModel):
    items: list[TransactionResponse]
    total: int
    limit: int
    offset: int


class AuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID | None
    actor_type: AuditActorType
    entity_type: str
    entity_id: uuid.UUID | None
    action: str
    metadata_json: dict[str, Any] | None
    created_at: datetime


class UploadDocumentResponse(BaseModel):
    document: DocumentResponse
    parsed_transactions_count: int
    message: str
