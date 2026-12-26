"""Phase 3A compliance agent runs table (durable HITL state snapshots).

Revision ID: 0003_phase3_agent_runs
Revises: 0002_phase2_fintech_tables
Create Date: 2026-12-26 20:42:00+05:30
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_phase3_agent_runs"
down_revision: str | Sequence[str] | None = "0002_phase2_fintech_tables"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

compliance_run_status_enum = postgresql.ENUM(
    "running",
    "paused_hitl",
    "completed",
    "failed",
    name="compliance_run_status",
    create_type=False,
)


def upgrade() -> None:
    bind = op.get_bind()
    compliance_run_status_enum.create(bind, checkfirst=True)

    op.create_table(
        "compliance_runs",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("transaction_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("thread_id", sa.String(length=120), nullable=False),
        sa.Column(
            "status",
            compliance_run_status_enum,
            nullable=False,
            server_default="running",
        ),
        sa.Column("current_node", sa.String(length=100), nullable=False),
        sa.Column(
            "state_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column(
            "llm_provider",
            sa.String(length=50),
            nullable=False,
            server_default="deterministic",
        ),
        sa.Column("decision", sa.String(length=32), nullable=True),
        sa.Column("decision_note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["transaction_id"], ["transactions.id"], ondelete="CASCADE"
        ),
    )
    op.create_index(
        "ix_compliance_runs_user_id", "compliance_runs", ["user_id"], unique=False
    )
    op.create_index(
        "ix_compliance_runs_transaction_id",
        "compliance_runs",
        ["transaction_id"],
        unique=False,
    )
    op.create_index(
        "ix_compliance_runs_thread_id", "compliance_runs", ["thread_id"], unique=True
    )


def downgrade() -> None:
    op.drop_index("ix_compliance_runs_thread_id", table_name="compliance_runs")
    op.drop_index("ix_compliance_runs_transaction_id", table_name="compliance_runs")
    op.drop_index("ix_compliance_runs_user_id", table_name="compliance_runs")
    op.drop_table("compliance_runs")

    bind = op.get_bind()
    compliance_run_status_enum.drop(bind, checkfirst=True)
