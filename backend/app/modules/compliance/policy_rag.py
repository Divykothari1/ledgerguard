"""Lightweight policy context retrieval over uploaded policy PDFs (pypdf) + built-in fallback."""

from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Any

from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.ingestion.models import Document, DocumentStatus, DocumentType

# Matches the ingestion storage directory without modifying ingestion code.
UPLOADS_DIR = Path(__file__).resolve().parents[3] / "uploads"

TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9_-]{1,}")
STOPWORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "that",
        "this",
        "from",
        "must",
        "shall",
        "are",
        "not",
        "any",
        "all",
        "has",
        "have",
        "will",
        "been",
        "per",
        "into",
        "above",
        "below",
    }
)

BUILTIN_POLICIES: dict[str, dict[str, str]] = {
    "LG-POL-001": {
        "citation": "LG-POL-001",
        "title": "High-Value Disbursement Controls",
        "source": "builtin_policy",
        "text": (
            "Transactions between INR 50,000.00 and INR 199,999.99 require secondary "
            "finance analyst review (HIGH_VALUE_REVIEW). Transactions at or above "
            "INR 200,000.00 require critical manager sign-off before payout "
            "(HIGH_VALUE_CRITICAL)."
        ),
    },
    "LG-POL-002": {
        "citation": "LG-POL-002",
        "title": "Duplicate Invoice Prevention",
        "source": "builtin_policy",
        "text": (
            "An invoice number (case-insensitive, trimmed) may not be submitted more "
            "than once within the same organization ledger. Duplicate submissions "
            "must pause for human investigation to prevent double payment."
        ),
    },
    "LG-POL-003": {
        "citation": "LG-POL-003",
        "title": "Mandatory Invoice Documentation",
        "source": "builtin_policy",
        "text": (
            "Any disbursement at or above INR 10,000.00 must include a valid vendor "
            "invoice reference number before approval. Missing references must be "
            "held for manual verification."
        ),
    },
    "LG-POL-004": {
        "citation": "LG-POL-004",
        "title": "Round-Sum Anomaly Screening",
        "source": "builtin_policy",
        "text": (
            "Disbursements of INR 100,000.00 or more that are exact multiples of "
            "INR 25,000.00 require a low-severity reasonableness check to confirm "
            "supporting milestone or contract documentation."
        ),
    },
}


def _tokenize(text: str) -> set[str]:
    return {
        tok for tok in TOKEN_RE.findall(text.lower()) if tok not in STOPWORDS
    }


def _chunk_text(text: str, chunk_size: int = 500, overlap: int = 80) -> list[str]:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chunks: list[str] = []
    start = 0
    step = max(chunk_size - overlap, 100)
    while start < len(cleaned):
        end = min(start + chunk_size, len(cleaned))
        chunk = cleaned[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end == len(cleaned):
            break
        start += step
    return chunks


def _extract_pdf_chunks(doc: Document) -> list[tuple[str, str]]:
    uploads_root = UPLOADS_DIR.resolve()
    candidate = (uploads_root / doc.stored_filename).resolve()
    if candidate.parent != uploads_root or not candidate.is_file():
        return []

    try:
        reader = PdfReader(str(candidate))
        full_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    except Exception:
        return []

    return [(doc.original_filename, chunk) for chunk in _chunk_text(full_text)]


def retrieve_policy_context(
    db: Session,
    user_id: uuid.UUID,
    *,
    vendor_name: str,
    category: str | None,
    description: str | None,
    triggered_rules: list[dict[str, Any]],
    max_pdf_snippets: int = 3,
) -> list[dict[str, str]]:
    """Return relevant snippets from uploaded policy PDFs plus built-in policy citations."""
    query_parts = [vendor_name, category or "", description or ""]
    triggered_citations: list[str] = []
    for rule in triggered_rules:
        query_parts.append(str(rule.get("rule_code", "")))
        citation = str(rule.get("policy_citation", "")).strip()
        if citation:
            query_parts.append(citation)
            if citation not in triggered_citations:
                triggered_citations.append(citation)
        query_parts.append(str(rule.get("reason", "")))

    query_tokens = _tokenize(" ".join(query_parts))

    policy_docs = (
        db.execute(
            select(Document)
            .where(
                Document.user_id == user_id,
                Document.doc_type == DocumentType.POLICY_PDF,
                Document.status != DocumentStatus.FAILED,
            )
            .order_by(Document.created_at.desc())
        )
        .scalars()
        .all()
    )

    scored_chunks: list[tuple[int, str, str]] = []
    for doc in policy_docs:
        for source_name, chunk in _extract_pdf_chunks(doc):
            score = len(query_tokens & _tokenize(chunk))
            if score > 0:
                scored_chunks.append((score, source_name, chunk))

    snippets: list[dict[str, str]] = []
    if scored_chunks:
        scored_chunks.sort(key=lambda item: item[0], reverse=True)
        for score, source_name, chunk in scored_chunks[:max_pdf_snippets]:
            snippets.append(
                {
                    "source": source_name,
                    "citation": f"PDF:{source_name}",
                    "text": chunk,
                    "match_score": str(score),
                }
            )

    # Always include matching built-in policies (or defaults when no PDF matched).
    for citation in triggered_citations:
        builtin = BUILTIN_POLICIES.get(citation)
        if builtin:
            snippets.append(dict(builtin))

    if not snippets and not triggered_rules:
        snippets.append(
            {
                "source": "builtin_policy",
                "citation": "LG-POL-BASELINE",
                "text": (
                    "Transactions below INR 50,000.00 with a unique invoice reference "
                    "and no round-sum or duplicate anomaly are eligible for automated approval."
                ),
            }
        )

    return snippets
