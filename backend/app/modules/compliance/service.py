"""Business orchestration for LangGraph scans, durable HITL state, and reviews."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Literal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.ingestion.models import (
    AuditActorType,
    AuditLog,
    ComplianceFlag,
    ComplianceSeverity,
    ComplianceStatus,
    RiskStatus,
    Transaction,
)

from .graph import ComplianceState, run_compliance_scan_graph, run_hitl_resume_graph
from .models import ComplianceRun, ComplianceRunStatus
from .rules import build_user_invoice_index
from .schemas import (
    EnrichedFlagResponse,
    ReviewFlagResponse,
    ScanResponse,
    ScanTransactionResult,
)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _snapshot_transaction(tx: Transaction) -> dict[str, Any]:
    return {
        "id": str(tx.id),
        "document_id": str(tx.document_id),
        "transaction_date": (
            tx.transaction_date.isoformat() if tx.transaction_date else None
        ),
        "vendor_name": tx.vendor_name,
        "invoice_number": tx.invoice_number,
        "description": tx.description,
        "amount": f"{Decimal(tx.amount):.2f}",
        "currency": tx.currency,
        "category": tx.category,
    }


def _add_audit_log(
    db: Session,
    *,
    user_id: uuid.UUID,
    actor_type: AuditActorType,
    entity_type: str,
    entity_id: uuid.UUID,
    action: str,
    metadata_json: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditLog(
            user_id=user_id,
            actor_type=actor_type,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            metadata_json=metadata_json,
        )
    )


def scan_transactions(
    db: Session,
    *,
    user_id: uuid.UUID,
    document_id: uuid.UUID | None = None,
    include_already_scanned: bool = False,
) -> ScanResponse:
    """Run the LangGraph compliance scan over matching transactions for one user."""
    filters = [Transaction.user_id == user_id]
    if document_id is not None:
        filters.append(Transaction.document_id == document_id)
    if not include_already_scanned:
        filters.append(Transaction.risk_status == RiskStatus.PENDING)

    transactions = (
        db.execute(
            select(Transaction)
            .where(*filters)
            .order_by(Transaction.created_at.asc(), Transaction.id.asc())
        )
        .scalars()
        .all()
    )

    if not transactions:
        return ScanResponse(
            scanned=0,
            auto_approved=0,
            flagged_paused=0,
            flags_created=0,
            run_ids=[],
            results=[],
        )

    invoice_index = build_user_invoice_index(db, user_id)

    auto_approved = 0
    flagged_paused = 0
    total_flags_created = 0
    run_ids: list[uuid.UUID] = []
    results: list[ScanTransactionResult] = []

    for tx in transactions:
        run_id = uuid.uuid4()
        thread_id = f"lg-compliance-{tx.id.hex[:12]}-{run_id.hex[:12]}"
        initial_state: ComplianceState = {
            "run_id": str(run_id),
            "thread_id": thread_id,
            "user_id": str(user_id),
            "transaction_id": str(tx.id),
            "transaction_snapshot": _snapshot_transaction(tx),
            "node_history": [],
            "escalations": [],
        }

        final_state = run_compliance_scan_graph(
            db,
            user_id=user_id,
            transaction=tx,
            invoice_index=invoice_index,
            initial_state=initial_state,
        )

        triggered_rules = final_state.get("triggered_rules", [])
        run_status = ComplianceRunStatus(
            final_state.get("status", ComplianceRunStatus.COMPLETED.value)
        )
        llm_provider = str(final_state.get("llm_provider", "deterministic"))
        confidence_score = float(final_state.get("confidence_score", 0.0))
        decision = final_state.get("decision")

        created_flags_for_tx = 0
        if run_status == ComplianceRunStatus.PAUSED_HITL:
            existing_open_codes = set(
                db.execute(
                    select(ComplianceFlag.rule_code).where(
                        ComplianceFlag.transaction_id == tx.id,
                        ComplianceFlag.status == ComplianceStatus.OPEN,
                    )
                )
                .scalars()
                .all()
            )
            for rule_dict in triggered_rules:
                code = str(rule_dict["rule_code"])
                if include_already_scanned and code in existing_open_codes:
                    continue
                db.add(
                    ComplianceFlag(
                        transaction_id=tx.id,
                        rule_code=code,
                        severity=ComplianceSeverity(rule_dict["severity"]),
                        reason=str(rule_dict["reason"]),
                        policy_citation=str(rule_dict.get("policy_citation") or "")
                        or None,
                        status=ComplianceStatus.OPEN,
                    )
                )
                created_flags_for_tx += 1

            tx.risk_status = RiskStatus.FLAGGED
            flagged_paused += 1
            total_flags_created += created_flags_for_tx
            audit_action = "compliance_flagged_paused"
        else:
            tx.risk_status = RiskStatus.AUTO_APPROVED
            auto_approved += 1
            audit_action = "compliance_auto_approved"

        run = ComplianceRun(
            id=run_id,
            user_id=user_id,
            transaction_id=tx.id,
            thread_id=thread_id,
            status=run_status,
            current_node=str(final_state.get("current_node", "rule_check_node")),
            state_json=dict(final_state),
            llm_provider=llm_provider,
            decision=decision,
            decision_note=None,
        )
        db.add(run)
        db.flush()

        _add_audit_log(
            db,
            user_id=user_id,
            actor_type=AuditActorType.AGENT,
            entity_type="compliance_run",
            entity_id=run.id,
            action=audit_action,
            metadata_json={
                "transaction_id": str(tx.id),
                "thread_id": thread_id,
                "triggered_rules": [str(r["rule_code"]) for r in triggered_rules],
                "flags_created": created_flags_for_tx,
                "llm_provider": llm_provider,
                "confidence_score": confidence_score,
                "risk_status": tx.risk_status.value,
            },
        )
        db.commit()

        run_ids.append(run.id)
        results.append(
            ScanTransactionResult(
                transaction_id=tx.id,
                run_id=run.id,
                thread_id=thread_id,
                status=run_status,
                risk_status=tx.risk_status,
                decision=decision,
                llm_provider=llm_provider,
                confidence_score=confidence_score,
                flags_created=created_flags_for_tx,
                triggered_rules=[str(r["rule_code"]) for r in triggered_rules],
            )
        )

    return ScanResponse(
        scanned=len(transactions),
        auto_approved=auto_approved,
        flagged_paused=flagged_paused,
        flags_created=total_flags_created,
        run_ids=run_ids,
        results=results,
    )


def list_runs_for_user(
    db: Session,
    *,
    user_id: uuid.UUID,
    status_filter: ComplianceRunStatus | None = None,
) -> list[ComplianceRun]:
    filters = [ComplianceRun.user_id == user_id]
    if status_filter is not None:
        filters.append(ComplianceRun.status == status_filter)
    return list(
        db.execute(
            select(ComplianceRun)
            .where(*filters)
            .order_by(ComplianceRun.created_at.desc())
        )
        .scalars()
        .all()
    )


def list_enriched_flags_for_user(
    db: Session,
    *,
    user_id: uuid.UUID,
    status_filter: ComplianceStatus | None = None,
    severity_filter: ComplianceSeverity | None = None,
) -> list[EnrichedFlagResponse]:
    filters = [Transaction.user_id == user_id]
    if status_filter is not None:
        filters.append(ComplianceFlag.status == status_filter)
    if severity_filter is not None:
        filters.append(ComplianceFlag.severity == severity_filter)

    rows = db.execute(
        select(ComplianceFlag, Transaction)
        .join(Transaction, ComplianceFlag.transaction_id == Transaction.id)
        .where(*filters)
        .order_by(ComplianceFlag.created_at.desc(), ComplianceFlag.id.asc())
    ).all()

    if not rows:
        return []

    tx_ids = {tx.id for _, tx in rows}
    runs = (
        db.execute(
            select(ComplianceRun)
            .where(
                ComplianceRun.user_id == user_id,
                ComplianceRun.transaction_id.in_(tx_ids),
            )
            .order_by(ComplianceRun.created_at.desc())
        )
        .scalars()
        .all()
    )

    latest_run_by_tx: dict[uuid.UUID, ComplianceRun] = {}
    for run in runs:
        if run.transaction_id not in latest_run_by_tx:
            latest_run_by_tx[run.transaction_id] = run

    items: list[EnrichedFlagResponse] = []
    for flag, tx in rows:
        run = latest_run_by_tx.get(tx.id)
        state = run.state_json if run and isinstance(run.state_json, dict) else {}
        raw_conf = state.get("confidence_score")
        confidence = float(raw_conf) if isinstance(raw_conf, (int, float)) else None
        raw_reasoning = state.get("reasoning")
        reasoning = str(raw_reasoning) if isinstance(raw_reasoning, str) else None

        items.append(
            EnrichedFlagResponse(
                id=flag.id,
                transaction_id=flag.transaction_id,
                rule_code=flag.rule_code,
                severity=flag.severity,
                reason=flag.reason,
                policy_citation=flag.policy_citation,
                status=flag.status,
                reviewed_by=flag.reviewed_by,
                reviewed_at=flag.reviewed_at,
                created_at=flag.created_at,
                vendor_name=tx.vendor_name,
                invoice_number=tx.invoice_number,
                amount=Decimal(tx.amount),
                currency=tx.currency,
                transaction_date=tx.transaction_date,
                risk_status=tx.risk_status,
                run_id=run.id if run else None,
                run_status=run.status if run else None,
                llm_provider=run.llm_provider if run else None,
                confidence_score=confidence,
                reasoning=reasoning,
            )
        )

    return items


def review_flag(
    db: Session,
    *,
    user_id: uuid.UUID,
    flag_id: uuid.UUID,
    decision: Literal["approve", "reject", "escalate"],
    note: str | None,
) -> ReviewFlagResponse:
    """Resume the paused LangGraph compliance workflow for a human analyst decision.

    Multi-flag safety rule:
    - ``approve`` resolves ONLY the targeted flag. The parent transaction transitions
      from ``flagged`` to ``approved`` (and the run to ``completed``) ONLY when zero
      other ``open`` flags remain on the same transaction.
    - ``reject`` resolves the targeted flag and any other ``open`` flags on the same
      transaction, sets ``risk_status='rejected'``, and completes the run.
    - ``escalate`` keeps the flag ``open``, keeps ``risk_status='flagged'``, keeps the
      run ``paused_hitl``, and records the escalation note.
    """
    row = db.execute(
        select(ComplianceFlag, Transaction)
        .join(Transaction, ComplianceFlag.transaction_id == Transaction.id)
        .where(
            ComplianceFlag.id == flag_id,
            Transaction.user_id == user_id,
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Compliance flag not found.",
        )

    flag, tx = row
    now = _utcnow()
    cleaned_note = note.strip() if note and note.strip() else None

    if decision == "approve":
        flag.status = ComplianceStatus.RESOLVED
        flag.reviewed_by = user_id
        flag.reviewed_at = now
        db.flush()
    elif decision == "reject":
        sibling_open_flags = (
            db.execute(
                select(ComplianceFlag).where(
                    ComplianceFlag.transaction_id == tx.id,
                    ComplianceFlag.status == ComplianceStatus.OPEN,
                )
            )
            .scalars()
            .all()
        )
        for open_flag in sibling_open_flags:
            open_flag.status = ComplianceStatus.RESOLVED
            open_flag.reviewed_by = user_id
            open_flag.reviewed_at = now
        flag.status = ComplianceStatus.RESOLVED
        flag.reviewed_by = user_id
        flag.reviewed_at = now
        db.flush()
    else:
        # escalate: leave flag open, record latest reviewer metadata.
        flag.status = ComplianceStatus.OPEN
        flag.reviewed_by = user_id
        flag.reviewed_at = now
        db.flush()

    remaining_open_flags = len(
        db.execute(
            select(ComplianceFlag.id).where(
                ComplianceFlag.transaction_id == tx.id,
                ComplianceFlag.status == ComplianceStatus.OPEN,
            )
        )
        .scalars()
        .all()
    )

    latest_run = db.execute(
        select(ComplianceRun)
        .where(
            ComplianceRun.user_id == user_id,
            ComplianceRun.transaction_id == tx.id,
        )
        .order_by(ComplianceRun.created_at.desc())
    ).scalars().first()

    base_state: ComplianceState = (
        dict(latest_run.state_json)  # type: ignore[arg-type]
        if latest_run and isinstance(latest_run.state_json, dict)
        else {
            "user_id": str(user_id),
            "transaction_id": str(tx.id),
            "transaction_snapshot": _snapshot_transaction(tx),
            "node_history": [],
            "escalations": [],
        }
    )

    resumed_state = run_hitl_resume_graph(
        base_state,
        decision=decision,
        note=cleaned_note,
        reviewer_id=user_id,
        reviewed_at_iso=now.isoformat(),
        remaining_open_flags_after_flag=remaining_open_flags,
    )

    tx.risk_status = RiskStatus(resumed_state["resulting_risk_status"])

    if latest_run is not None:
        latest_run.status = ComplianceRunStatus(resumed_state["status"])
        latest_run.current_node = str(resumed_state["current_node"])
        latest_run.state_json = dict(resumed_state)
        latest_run.decision = decision
        latest_run.decision_note = cleaned_note

    _add_audit_log(
        db,
        user_id=user_id,
        actor_type=AuditActorType.USER,
        entity_type="compliance_flag",
        entity_id=flag.id,
        action="flag_reviewed",
        metadata_json={
            "decision": decision,
            "note": cleaned_note,
            "rule_code": flag.rule_code,
            "transaction_id": str(tx.id),
            "run_id": str(latest_run.id) if latest_run else None,
            "remaining_open_flags": remaining_open_flags,
            "resulting_risk_status": tx.risk_status.value,
        },
    )

    db.commit()

    if decision == "approve" and remaining_open_flags > 0:
        message = (
            f"Flag resolved. Transaction remains flagged because "
            f"{remaining_open_flags} other open flag(s) still require review."
        )
    elif decision == "approve":
        message = "Flag resolved and transaction approved."
    elif decision == "reject":
        message = "Transaction rejected and all open flags resolved."
    else:
        message = "Flag escalated; transaction remains paused for further review."

    return ReviewFlagResponse(
        flag_id=flag.id,
        flag_status=flag.status,
        transaction_id=tx.id,
        risk_status=tx.risk_status,
        run_id=latest_run.id if latest_run else None,
        run_status=latest_run.status if latest_run else None,
        decision=decision,
        note=cleaned_note,
        remaining_open_flags=remaining_open_flags,
        reviewed_by=user_id,
        reviewed_at=now,
        message=message,
    )
