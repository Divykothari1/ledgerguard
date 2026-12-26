"""Alembic migration environment for LedgerGuard.

Loads ``DATABASE_URL`` directly from ``backend/.env`` via ``python-dotenv`` and
builds the SQLAlchemy engine directly with ``create_engine(..., poolclass=pool.NullPool)``
so URL-encoded characters such as ``%40`` never trigger ConfigParser interpolation errors.
"""

from __future__ import annotations

import os
import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from dotenv import load_dotenv
from sqlalchemy import create_engine, pool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR / ".env")

# Import Base and EVERY ORM model module so target_metadata sees all tables.
from app.db import Base  # noqa: E402
from app.modules.auth import models as auth_models  # noqa: E402, F401
from app.modules.ingestion import models as ingestion_models  # noqa: E402, F401
from app.modules.compliance import models as compliance_models  # noqa: E402, F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _get_database_url() -> str:
    url = os.getenv("DATABASE_URL", "").strip()
    if not url:
        raise RuntimeError(
            "DATABASE_URL is not set. Define it in backend/.env or the environment."
        )
    return url


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode without creating a live DB connection."""
    database_url = _get_database_url()
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode using create_engine directly (safe for %40)."""
    database_url = _get_database_url()
    connectable = create_engine(
        database_url,
        poolclass=pool.NullPool,
        future=True,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
