"""SQLAlchemy 2.0 ORM model for durable LangGraph compliance workflow runs."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, DateTime, Enum, ForeignKey, String, Text, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

# Renders native JSONB on PostgreSQL while staying testable on SQLite.
JSONBType = JSON().with_variant(JSONB(), "postgresql")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _enum_values(enum_cls: type[enum.Enum]) -> list[str]:
    return [member.value for member in enum_cls]


class ComplianceRunStatus(str, enum.Enum):
    RUNNING = "running"
    PAUSED_HITL = "paused_hitl"
    COMPLETED = "completed"
    FAILED = "failed"


class ComplianceDecision(str, enum.Enum):
    AUTO_APPROVED = "auto_approved"
    APPROVE = "approve"
    REJECT = "reject"
    ESCALATE = "escalate"


class ComplianceRun(Base):
    """Durable workflow run/pause snapshot for a transaction compliance check."""

    __tablename__ = "compliance_runs"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    transaction_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("transactions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    thread_id: Mapped[str] = mapped_column(
        String(120), unique=True, index=True, nullable=False
    )
    status: Mapped[ComplianceRunStatus] = mapped_column(
        Enum(
            ComplianceRunStatus,
            name="compliance_run_status",
            values_callable=_enum_values,
            native_enum=True,
        ),
        nullable=False,
        default=ComplianceRunStatus.RUNNING,
        server_default=ComplianceRunStatus.RUNNING.value,
    )
    current_node: Mapped[str] = mapped_column(String(100), nullable=False)
    state_json: Mapped[dict[str, Any]] = mapped_column(JSONBType, nullable=False)
    llm_provider: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="deterministic",
        server_default="deterministic",
    )
    decision: Mapped[str | None] = mapped_column(String(32), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.now(),
    )
