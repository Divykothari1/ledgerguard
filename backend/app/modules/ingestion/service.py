"""File validation, safe local storage, SHA-256 deduplication, and CSV parsing."""

from __future__ import annotations

import csv
import hashlib
import io
import re
import uuid
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import (
    AuditActorType,
    AuditLog,
    Document,
    DocumentStatus,
    DocumentType,
    RiskStatus,
    Transaction,
)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
READ_CHUNK_SIZE = 64 * 1024
MAX_AMOUNT_ABS = Decimal("999999999999.99")  # NUMERIC(14, 2) max magnitude

# Always resolves to /backend/uploads regardless of working directory.
UPLOADS_DIR = Path(__file__).resolve().parents[3] / "uploads"

ALLOWED_UPLOAD_RULES: dict[DocumentType, tuple[str, frozenset[str]]] = {
    DocumentType.TRANSACTIONS_CSV: (
        ".csv",
        frozenset(
            {
                "text/csv",
                "application/csv",
                "application/vnd.ms-excel",
                "text/plain",
            }
        ),
    ),
    DocumentType.INVOICE_PDF: (
        ".pdf",
        frozenset({"application/pdf", "application/x-pdf"}),
    ),
    DocumentType.POLICY_PDF: (
        ".pdf",
        frozenset({"application/pdf", "application/x-pdf"}),
    ),
}

COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    "transaction_date": (
        "transaction_date",
        "date",
        "txn_date",
        "invoice_date",
        "posting_date",
    ),
    "vendor_name": (
        "vendor_name",
        "vendor",
        "merchant_name",
        "merchant",
        "supplier",
        "supplier_name",
        "payee",
    ),
    "invoice_number": (
        "invoice_number",
        "invoice_no",
        "invoice_id",
        "inv_no",
        "ref_no",
        "reference",
    ),
    "description": (
        "description",
        "desc",
        "memo",
        "narration",
        "notes",
        "line_item",
    ),
    "amount": (
        "amount",
        "total",
        "total_amount",
        "value",
        "net_amount",
        "inr_amount",
    ),
    "currency": ("currency", "curr", "ccy"),
    "category": ("category", "expense_category", "head", "type"),
}

SUPPORTED_DATE_FORMATS = ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d")
CURRENCY_CLEAN_RE = re.compile(r"^(?:INR|RS\.?|USD|EUR|GBP|₹|\$|€|£)\s*", re.IGNORECASE)


class CsvParseError(Exception):
    """Raised when an uploaded CSV file fails structural or row validation."""


def _sanitize_original_filename(raw_name: str | None) -> str:
    if not raw_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must have a filename.",
        )
    # Strip any directory components (Windows or POSIX) and control characters.
    base = raw_name.replace("\\", "/").split("/")[-1]
    cleaned = re.sub(r"[\x00-\x1f\x7f]+", "", base).strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded filename is invalid.",
        )
    if len(cleaned) > 255:
        suffix = Path(cleaned).suffix[:16]
        cleaned = f"{cleaned[: 255 - len(suffix)]}{suffix}"
    return cleaned


def _normalize_mime_type(raw_mime: str | None) -> str:
    if not raw_mime:
        return ""
    return raw_mime.split(";", maxsplit=1)[0].strip().lower()


def _normalize_header(name: str) -> str:
    return re.sub(r"[\s\-]+", "_", name.strip().lower())


def _parse_amount(raw_value: str, row_num: int) -> Decimal:
    cleaned = raw_value.strip()
    if not cleaned:
        raise CsvParseError(f"Row {row_num}: amount is missing.")

    cleaned = CURRENCY_CLEAN_RE.sub("", cleaned).replace(",", "").strip()
    try:
        amount = Decimal(cleaned)
    except InvalidOperation as exc:
        raise CsvParseError(f"Row {row_num}: invalid amount '{raw_value}'.") from exc

    if not amount.is_finite():
        raise CsvParseError(f"Row {row_num}: amount must be finite.")

    quantized = amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if abs(quantized) > MAX_AMOUNT_ABS:
        raise CsvParseError(f"Row {row_num}: amount exceeds NUMERIC(14, 2) range.")
    return quantized


def _parse_date(raw_value: str | None, row_num: int) -> date | None:
    if raw_value is None:
        return None
    cleaned = raw_value.strip()
    if not cleaned:
        return None
    for fmt in SUPPORTED_DATE_FORMATS:
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    raise CsvParseError(
        f"Row {row_num}: invalid date '{raw_value}'. "
        "Use YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, or YYYY/MM/DD."
    )


def _resolve_column_map(fieldnames: list[str]) -> dict[str, str]:
    normalized_to_original: dict[str, str] = {}
    for col in fieldnames:
        if col is None:
            continue
        norm = _normalize_header(col)
        if norm and norm not in normalized_to_original:
            normalized_to_original[norm] = col

    mapping: dict[str, str] = {}
    for canonical, aliases in COLUMN_ALIASES.items():
        for alias in aliases:
            if alias in normalized_to_original:
                mapping[canonical] = normalized_to_original[alias]
                break

    missing = [key for key in ("vendor_name", "amount") if key not in mapping]
    if missing:
        raise CsvParseError(
            "CSV is missing required column(s): "
            + ", ".join(missing)
            + ". Expected headers such as vendor/vendor_name and amount/total."
        )
    return mapping


def parse_transactions_csv(
    content: bytes, *, document_id: uuid.UUID, user_id: uuid.UUID
) -> list[Transaction]:
    """Parse CSV bytes into unsaved Transaction ORM instances using Decimal math."""
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise CsvParseError("CSV file must be UTF-8 encoded.") from exc

    reader = csv.DictReader(io.StringIO(text, newline=""))
    if not reader.fieldnames:
        raise CsvParseError("CSV file has no header row.")

    col_map = _resolve_column_map(list(reader.fieldnames))
    transactions: list[Transaction] = []

    for row_num, raw_row in enumerate(reader, start=2):
        # Preserve original columns as clean JSON-serializable strings.
        clean_raw_row = {
            str(k): (v if v is not None else "")
            for k, v in raw_row.items()
            if k is not None
        }
        if not any(str(v).strip() for v in clean_raw_row.values()):
            continue

        vendor = (raw_row.get(col_map["vendor_name"]) or "").strip()
        if not vendor:
            raise CsvParseError(f"Row {row_num}: vendor name is missing.")

        amount = _parse_amount(raw_row.get(col_map["amount"]) or "", row_num)

        txn_date = (
            _parse_date(raw_row.get(col_map["transaction_date"]), row_num)
            if "transaction_date" in col_map
            else None
        )
        invoice_number = (
            (raw_row.get(col_map["invoice_number"]) or "").strip() or None
            if "invoice_number" in col_map
            else None
        )
        description = (
            (raw_row.get(col_map["description"]) or "").strip() or None
            if "description" in col_map
            else None
        )
        currency = (
            ((raw_row.get(col_map["currency"]) or "").strip().upper() or "INR")
            if "currency" in col_map
            else "INR"
        )[:10]
        category = (
            (raw_row.get(col_map["category"]) or "").strip() or None
            if "category" in col_map
            else None
        )

        transactions.append(
            Transaction(
                document_id=document_id,
                user_id=user_id,
                transaction_date=txn_date,
                vendor_name=vendor[:255],
                invoice_number=invoice_number[:100] if invoice_number else None,
                description=description,
                amount=amount,
                currency=currency,
                category=category[:100] if category else None,
                risk_status=RiskStatus.PENDING,
                raw_row_json=clean_raw_row,
            )
        )

    if not transactions:
        raise CsvParseError("CSV file contains no transaction rows.")

    return transactions


async def _read_and_validate_upload(
    file: UploadFile, doc_type: DocumentType
) -> tuple[str, str, str, bytes, str]:
    original_filename = _sanitize_original_filename(file.filename)
    extension = Path(original_filename).suffix.lower()
    expected_ext, allowed_mimes = ALLOWED_UPLOAD_RULES[doc_type]

    if extension != expected_ext:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Invalid file extension '{extension or '(none)'}' for "
                f"doc_type '{doc_type.value}'. Expected '{expected_ext}'."
            ),
        )

    mime_type = _normalize_mime_type(file.content_type)
    if mime_type not in allowed_mimes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Unsupported MIME type '{mime_type or '(missing)'}' for "
                f"doc_type '{doc_type.value}'."
            ),
        )

    hasher = hashlib.sha256()
    buffer = bytearray()
    while True:
        chunk = await file.read(READ_CHUNK_SIZE)
        if not chunk:
            break
        buffer.extend(chunk)
        if len(buffer) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail="File exceeds the 10 MB upload limit.",
            )
        hasher.update(chunk)

    if not buffer:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    content = bytes(buffer)
    if expected_ext == ".pdf" and not content.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file does not appear to be a valid PDF.",
        )

    return original_filename, extension, mime_type, content, hasher.hexdigest()


def _save_file_safely(content: bytes, extension: str) -> tuple[str, Path]:
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    uploads_root = UPLOADS_DIR.resolve()
    stored_filename = f"{uuid.uuid4().hex}{extension}"
    target_path = (uploads_root / stored_filename).resolve()

    if target_path.parent != uploads_root:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to construct a safe storage path.",
        )

    target_path.write_bytes(content)
    return stored_filename, target_path


def _unlink_quietly(path: Path | None) -> None:
    if path is None:
        return
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def _add_audit_log(
    db: Session,
    *,
    user_id: uuid.UUID,
    entity_type: str,
    entity_id: uuid.UUID,
    action: str,
    metadata_json: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditLog(
            user_id=user_id,
            actor_type=AuditActorType.USER,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            metadata_json=metadata_json,
        )
    )


async def handle_document_upload(
    *,
    file: UploadFile,
    doc_type: DocumentType,
    user_id: uuid.UUID,
    db: Session,
) -> tuple[Document, int, str]:
    """Validate, deduplicate, persist, and (for CSV) parse an uploaded document."""
    (
        original_filename,
        extension,
        mime_type,
        content,
        file_hash,
    ) = await _read_and_validate_upload(file, doc_type)

    existing = db.execute(
        select(Document).where(
            Document.user_id == user_id,
            Document.file_hash == file_hash,
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This file has already been uploaded.",
        )

    stored_filename, saved_path = _save_file_safely(content, extension)

    document = Document(
        user_id=user_id,
        original_filename=original_filename,
        stored_filename=stored_filename,
        mime_type=mime_type,
        doc_type=doc_type,
        file_size_bytes=len(content),
        file_hash=file_hash,
        status=DocumentStatus.UPLOADED,
    )

    try:
        db.add(document)
        db.flush()
        _add_audit_log(
            db,
            user_id=user_id,
            entity_type="document",
            entity_id=document.id,
            action="document_uploaded",
            metadata_json={
                "original_filename": original_filename,
                "doc_type": doc_type.value,
                "file_size_bytes": len(content),
                "file_hash": file_hash,
            },
        )

        if doc_type == DocumentType.TRANSACTIONS_CSV:
            try:
                parsed_transactions = parse_transactions_csv(
                    content, document_id=document.id, user_id=user_id
                )
            except CsvParseError as exc:
                document.status = DocumentStatus.FAILED
                document.error_message = str(exc)
                _add_audit_log(
                    db,
                    user_id=user_id,
                    entity_type="document",
                    entity_id=document.id,
                    action="csv_parse_failed",
                    metadata_json={"error": str(exc)},
                )
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=str(exc),
                ) from exc

            db.add_all(parsed_transactions)
            document.status = DocumentStatus.PARSED
            document.row_count = len(parsed_transactions)
            _add_audit_log(
                db,
                user_id=user_id,
                entity_type="document",
                entity_id=document.id,
                action="csv_parsed",
                metadata_json={"row_count": len(parsed_transactions)},
            )
            db.commit()
            db.refresh(document)
            return (
                document,
                len(parsed_transactions),
                f"Uploaded and parsed {len(parsed_transactions)} transaction(s).",
            )

        db.commit()
        db.refresh(document)
        return document, 0, "Document uploaded successfully."

    except IntegrityError as exc:
        db.rollback()
        _unlink_quietly(saved_path)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This file has already been uploaded.",
        ) from exc
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        _unlink_quietly(saved_path)
        raise
