"""Deterministic compliance rules using exact Decimal arithmetic (never floats)."""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.ingestion.models import ComplianceSeverity, Transaction

HIGH_VALUE_CRITICAL_THRESHOLD = Decimal("200000.00")
HIGH_VALUE_REVIEW_THRESHOLD = Decimal("50000.00")
MISSING_INVOICE_THRESHOLD = Decimal("10000.00")
ROUND_SUM_MIN_THRESHOLD = Decimal("100000.00")
ROUND_SUM_MODULUS = Decimal("25000.00")


@dataclass(frozen=True, slots=True)
class TriggeredRule:
    rule_code: str
    severity: ComplianceSeverity
    policy_citation: str
    reason: str
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "rule_code": self.rule_code,
            "severity": self.severity.value,
            "policy_citation": self.policy_citation,
            "reason": self.reason,
            "metadata": self.metadata,
        }


def normalize_invoice_number(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip().lower()
    return cleaned or None


def build_user_invoice_index(
    db: Session, user_id: uuid.UUID
) -> dict[str, list[str]]:
    """Map normalized invoice_number -> list of transaction IDs for one user."""
    rows = db.execute(
        select(Transaction.id, Transaction.invoice_number).where(
            Transaction.user_id == user_id
        )
    ).all()

    index: dict[str, list[str]] = defaultdict(list)
    for tx_id, invoice_number in rows:
        normalized = normalize_invoice_number(invoice_number)
        if normalized is not None:
            index[normalized].append(str(tx_id))
    return dict(index)


def evaluate_rules(
    transaction: Transaction,
    invoice_index: dict[str, list[str]],
) -> list[TriggeredRule]:
    """Run all deterministic compliance rules against a single transaction."""
    amount = Decimal(transaction.amount)
    currency = (transaction.currency or "INR").upper()
    norm_invoice = normalize_invoice_number(transaction.invoice_number)
    tx_id_str = str(transaction.id)

    triggered: list[TriggeredRule] = []

    if amount >= HIGH_VALUE_CRITICAL_THRESHOLD:
        triggered.append(
            TriggeredRule(
                rule_code="HIGH_VALUE_CRITICAL",
                severity=ComplianceSeverity.HIGH,
                policy_citation="LG-POL-001",
                reason=(
                    f"Transaction amount {currency} {amount:.2f} meets or exceeds "
                    f"the critical approval threshold ({currency} {HIGH_VALUE_CRITICAL_THRESHOLD:.2f})."
                ),
                metadata={
                    "amount": f"{amount:.2f}",
                    "threshold": f"{HIGH_VALUE_CRITICAL_THRESHOLD:.2f}",
                },
            )
        )
    elif amount >= HIGH_VALUE_REVIEW_THRESHOLD:
        triggered.append(
            TriggeredRule(
                rule_code="HIGH_VALUE_REVIEW",
                severity=ComplianceSeverity.MEDIUM,
                policy_citation="LG-POL-001",
                reason=(
                    f"Transaction amount {currency} {amount:.2f} falls within the "
                    f"secondary review band ({currency} {HIGH_VALUE_REVIEW_THRESHOLD:.2f} "
                    f"to below {currency} {HIGH_VALUE_CRITICAL_THRESHOLD:.2f})."
                ),
                metadata={
                    "amount": f"{amount:.2f}",
                    "min_threshold": f"{HIGH_VALUE_REVIEW_THRESHOLD:.2f}",
                    "max_threshold": f"{HIGH_VALUE_CRITICAL_THRESHOLD:.2f}",
                },
            )
        )

    if norm_invoice is not None:
        all_matches = invoice_index.get(norm_invoice, [])
        if len(all_matches) > 1:
            other_matches = [mid for mid in all_matches if mid != tx_id_str]
            triggered.append(
                TriggeredRule(
                    rule_code="DUPLICATE_INVOICE",
                    severity=ComplianceSeverity.HIGH,
                    policy_citation="LG-POL-002",
                    reason=(
                        f"Invoice reference '{transaction.invoice_number.strip() if transaction.invoice_number else norm_invoice}' "
                        f"appears {len(all_matches)} times in this account's ledger."
                    ),
                    metadata={
                        "invoice_number": (transaction.invoice_number or "").strip(),
                        "occurrence_count": len(all_matches),
                        "matching_transaction_ids": other_matches,
                    },
                )
            )
    elif amount >= MISSING_INVOICE_THRESHOLD:
        triggered.append(
            TriggeredRule(
                rule_code="MISSING_INVOICE_REF",
                severity=ComplianceSeverity.MEDIUM,
                policy_citation="LG-POL-003",
                reason=(
                    f"Missing invoice reference for transaction amount {currency} {amount:.2f} "
                    f"(mandatory at or above {currency} {MISSING_INVOICE_THRESHOLD:.2f})."
                ),
                metadata={
                    "amount": f"{amount:.2f}",
                    "threshold": f"{MISSING_INVOICE_THRESHOLD:.2f}",
                },
            )
        )

    if (
        amount >= ROUND_SUM_MIN_THRESHOLD
        and amount % ROUND_SUM_MODULUS == Decimal("0.00")
    ):
        triggered.append(
            TriggeredRule(
                rule_code="ROUND_SUM_ANOMALY",
                severity=ComplianceSeverity.LOW,
                policy_citation="LG-POL-004",
                reason=(
                    f"Large round-sum amount {currency} {amount:.2f} is an exact "
                    f"multiple of {currency} {ROUND_SUM_MODULUS:.2f}."
                ),
                metadata={
                    "amount": f"{amount:.2f}",
                    "modulus": f"{ROUND_SUM_MODULUS:.2f}",
                    "min_threshold": f"{ROUND_SUM_MIN_THRESHOLD:.2f}",
                },
            )
        )

    return triggered
