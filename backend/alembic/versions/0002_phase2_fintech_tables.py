"""Phase 2A fintech tables (documents, transactions, compliance_flags, audit_logs).

Revision ID: 0002_phase2_fintech_tables
Revises: 0001_phase1_auth_baseline
Create Date: 2026-12-26 19:56:00+05:30
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_phase2_fintech_tables"
down_revision: str | Sequence[str] | None = "0001_phase1_auth_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

document_type_enum = postgresql.ENUM(
    "transactions_csv",
    "invoice_pdf",
    "policy_pdf",
    name="document_type",
    create_type=False,
)
document_status_enum = postgresql.ENUM(
    "uploaded",
    "parsed",
    "failed",
    name="document_status",
    create_type=False,
)
risk_status_enum = postgresql.ENUM(
    "pending",
    "auto_approved",
    "flagged",
    "approved",
    "rejected",
    name="risk_status",
    create_type=False,
)
compliance_severity_enum = postgresql.ENUM(
    "low",
    "medium",
    "high",
    name="compliance_severity",
    create_type=False,
)
compliance_status_enum = postgresql.ENUM(
    "open",
    "resolved",
    "dismissed",
    name="compliance_status",
    create_type=False,
)
audit_actor_type_enum = postgresql.ENUM(
    "user",
    "agent",
    "system",
    name="audit_actor_type",
    create_type=False,
)

ALL_ENUMS = (
    document_type_enum,
    document_status_enum,
    risk_status_enum,
    compliance_severity_enum,
    compliance_status_enum,
    audit_actor_type_enum,
)


def upgrade() -> None:
    bind = op.get_bind()
    for enum_type in ALL_ENUMS:
        enum_type.create(bind, checkfirst=True)

    op.create_table(
        "documents",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("original_filename", sa.String(length=255), nullable=False),
        sa.Column("stored_filename", sa.String(length=255), nullable=False),
        sa.Column("mime_type", sa.String(length=100), nullable=False),
        sa.Column("doc_type", document_type_enum, nullable=False),
        sa.Column("file_size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("file_hash", sa.CHAR(length=64), nullable=False),
        sa.Column(
            "status",
            document_status_enum,
            nullable=False,
            server_default="uploaded",
        ),
        sa.Column("row_count", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("stored_filename", name="uq_documents_stored_filename"),
        sa.UniqueConstraint(
            "user_id", "file_hash", name="uq_documents_user_file_hash"
        ),
    )
    op.create_index("ix_documents_user_id", "documents", ["user_id"], unique=False)

    op.create_table(
        "transactions",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("document_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("transaction_date", sa.Date(), nullable=True),
        sa.Column("vendor_name", sa.String(length=255), nullable=False),
        sa.Column("invoice_number", sa.String(length=100), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "currency",
            sa.String(length=10),
            nullable=False,
            server_default="INR",
        ),
        sa.Column("category", sa.String(length=100), nullable=True),
        sa.Column(
            "risk_status",
            risk_status_enum,
            nullable=False,
            server_default="pending",
        ),
        sa.Column(
            "raw_row_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["document_id"], ["documents.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
    )
    op.create_index(
        "ix_transactions_document_id", "transactions", ["document_id"], unique=False
    )
    op.create_index(
        "ix_transactions_user_id", "transactions", ["user_id"], unique=False
    )
    op.create_index(
        "ix_transactions_invoice_number",
        "transactions",
        ["invoice_number"],
        unique=False,
    )

    op.create_table(
        "compliance_flags",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("transaction_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("rule_code", sa.String(length=100), nullable=False),
        sa.Column("severity", compliance_severity_enum, nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("policy_citation", sa.Text(), nullable=True),
        sa.Column(
            "status",
            compliance_status_enum,
            nullable=False,
            server_default="open",
        ),
        sa.Column("reviewed_by", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["transaction_id"], ["transactions.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["reviewed_by"], ["users.id"], ondelete="SET NULL"),
    )
    op.create_index(
        "ix_compliance_flags_transaction_id",
        "compliance_flags",
        ["transaction_id"],
        unique=False,
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("actor_type", audit_actor_type_enum, nullable=False),
        sa.Column("entity_type", sa.String(length=100), nullable=False),
        sa.Column("entity_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("action", sa.String(length=100), nullable=False),
        sa.Column(
            "metadata_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
    )
    op.create_index("ix_audit_logs_user_id", "audit_logs", ["user_id"], unique=False)
    op.create_index(
        "ix_audit_logs_entity_id", "audit_logs", ["entity_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_audit_logs_entity_id", table_name="audit_logs")
    op.drop_index("ix_audit_logs_user_id", table_name="audit_logs")
    op.drop_table("audit_logs")

    op.drop_index("ix_compliance_flags_transaction_id", table_name="compliance_flags")
    op.drop_table("compliance_flags")

    op.drop_index("ix_transactions_invoice_number", table_name="transactions")
    op.drop_index("ix_transactions_user_id", table_name="transactions")
    op.drop_index("ix_transactions_document_id", table_name="transactions")
    op.drop_table("transactions")

    op.drop_index("ix_documents_user_id", table_name="documents")
    op.drop_table("documents")

    bind = op.get_bind()
    for enum_type in reversed(ALL_ENUMS):
        enum_type.drop(bind, checkfirst=True)
