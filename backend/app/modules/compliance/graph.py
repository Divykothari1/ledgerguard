"""4-node LangGraph StateGraph for transaction compliance screening and HITL resume.

Scan graph:
    rule_check_node -> policy_reasoning_node -> (risk_router_node)
        -> hitl_pause_node   -> END   (when any deterministic rule fires)
        -> auto_approve_node -> END   (when no rule fires)

Resume graph (invoked after human analyst review):
    hitl_finalize_node -> END

Durable pause/resume snapshots are stored in PostgreSQL ``compliance_runs.state_json``
via SQLAlchemy so workflows survive server restarts without psycopg v3 checkpointers.
"""

from __future__ import annotations

import uuid
from typing import Any, Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from sqlalchemy.orm import Session

from app.modules.ingestion.models import Transaction

from .llm import generate_compliance_reasoning
from .models import ComplianceRunStatus
from .policy_rag import retrieve_policy_context
from .rules import evaluate_rules


class ComplianceState(TypedDict, total=False):
    run_id: str
    thread_id: str
    user_id: str
    transaction_id: str
    transaction_snapshot: dict[str, Any]
    triggered_rules: list[dict[str, Any]]
    policy_snippets: list[dict[str, str]]
    reasoning: str
    confidence_score: float
    llm_provider: str
    route: Literal["pause_hitl", "auto_approve"]
    status: str
    current_node: str
    node_history: list[str]
    decision: str | None
    decision_note: str | None
    remaining_open_flags: int
    resulting_risk_status: str
    escalations: list[dict[str, Any]]
    reviewed_by: str | None
    reviewed_at: str | None


def risk_router_node(
    state: ComplianceState,
) -> Literal["hitl_pause_node", "auto_approve_node"]:
    """Conditional edge: any triggered deterministic rule forces HITL pause."""
    if state.get("triggered_rules"):
        return "hitl_pause_node"
    return "auto_approve_node"


def run_compliance_scan_graph(
    db: Session,
    *,
    user_id: uuid.UUID,
    transaction: Transaction,
    invoice_index: dict[str, list[str]],
    initial_state: ComplianceState,
) -> ComplianceState:
    """Execute the scan StateGraph for a single transaction and return final state."""

    def rule_check_node(state: ComplianceState) -> dict[str, Any]:
        rules = evaluate_rules(transaction, invoice_index)
        history = list(state.get("node_history", []))
        history.append("rule_check_node")
        return {
            "triggered_rules": [rule.to_dict() for rule in rules],
            "current_node": "rule_check_node",
            "node_history": history,
        }

    def policy_reasoning_node(state: ComplianceState) -> dict[str, Any]:
        triggered = state.get("triggered_rules", [])
        snippets = retrieve_policy_context(
            db,
            user_id,
            vendor_name=transaction.vendor_name,
            category=transaction.category,
            description=transaction.description,
            triggered_rules=triggered,
        )
        reasoning_result = generate_compliance_reasoning(
            state.get("transaction_snapshot", {}),
            triggered,
            snippets,
        )
        history = list(state.get("node_history", []))
        history.append("policy_reasoning_node")
        return {
            "policy_snippets": snippets,
            "reasoning": reasoning_result.reasoning,
            "confidence_score": reasoning_result.confidence_score,
            "llm_provider": reasoning_result.llm_provider,
            "current_node": "policy_reasoning_node",
            "node_history": history,
        }

    def hitl_pause_node(state: ComplianceState) -> dict[str, Any]:
        history = list(state.get("node_history", []))
        history.append("hitl_pause_node")
        return {
            "route": "pause_hitl",
            "status": ComplianceRunStatus.PAUSED_HITL.value,
            "resulting_risk_status": "flagged",
            "decision": None,
            "current_node": "hitl_pause_node",
            "node_history": history,
        }

    def auto_approve_node(state: ComplianceState) -> dict[str, Any]:
        history = list(state.get("node_history", []))
        history.append("auto_approve_node")
        return {
            "route": "auto_approve",
            "status": ComplianceRunStatus.COMPLETED.value,
            "resulting_risk_status": "auto_approved",
            "decision": "auto_approved",
            "current_node": "auto_approve_node",
            "node_history": history,
        }

    builder = StateGraph(ComplianceState)
    builder.add_node("rule_check_node", rule_check_node)
    builder.add_node("policy_reasoning_node", policy_reasoning_node)
    builder.add_node("hitl_pause_node", hitl_pause_node)
    builder.add_node("auto_approve_node", auto_approve_node)

    builder.add_edge(START, "rule_check_node")
    builder.add_edge("rule_check_node", "policy_reasoning_node")
    builder.add_conditional_edges(
        "policy_reasoning_node",
        risk_router_node,
        {
            "hitl_pause_node": "hitl_pause_node",
            "auto_approve_node": "auto_approve_node",
        },
    )
    builder.add_edge("hitl_pause_node", END)
    builder.add_edge("auto_approve_node", END)

    compiled = builder.compile()
    result = compiled.invoke(initial_state)
    return dict(result)  # type: ignore[return-value]


def run_hitl_resume_graph(
    saved_state: ComplianceState,
    *,
    decision: Literal["approve", "reject", "escalate"],
    note: str | None,
    reviewer_id: uuid.UUID,
    reviewed_at_iso: str,
    remaining_open_flags_after_flag: int,
) -> ComplianceState:
    """Resume a paused compliance workflow from persisted state_json via hitl_finalize_node."""

    def hitl_finalize_node(state: ComplianceState) -> dict[str, Any]:
        history = list(state.get("node_history", []))
        history.append("hitl_finalize_node")
        escalations = list(state.get("escalations", []))

        if decision == "approve":
            if remaining_open_flags_after_flag == 0:
                next_run_status = ComplianceRunStatus.COMPLETED.value
                next_risk_status = "approved"
            else:
                # Safety invariant: never clear transaction flag while other open flags remain.
                next_run_status = ComplianceRunStatus.PAUSED_HITL.value
                next_risk_status = "flagged"
        elif decision == "reject":
            next_run_status = ComplianceRunStatus.COMPLETED.value
            next_risk_status = "rejected"
        else:
            # escalate: keep paused_hitl & flagged while recording escalation trail.
            next_run_status = ComplianceRunStatus.PAUSED_HITL.value
            next_risk_status = "flagged"
            escalations.append(
                {
                    "reviewed_by": str(reviewer_id),
                    "reviewed_at": reviewed_at_iso,
                    "note": note,
                }
            )

        return {
            "status": next_run_status,
            "current_node": "hitl_finalize_node",
            "node_history": history,
            "decision": decision,
            "decision_note": note,
            "remaining_open_flags": (
                0 if decision == "reject" else remaining_open_flags_after_flag
            ),
            "resulting_risk_status": next_risk_status,
            "escalations": escalations,
            "reviewed_by": str(reviewer_id),
            "reviewed_at": reviewed_at_iso,
        }

    builder = StateGraph(ComplianceState)
    builder.add_node("hitl_finalize_node", hitl_finalize_node)
    builder.add_edge(START, "hitl_finalize_node")
    builder.add_edge("hitl_finalize_node", END)

    compiled = builder.compile()
    result = compiled.invoke(saved_state)
    return dict(result)  # type: ignore[return-value]
