#!/bin/sh
set -e

if [ "${RUN_MIGRATIONS:-true}" != "false" ]; then
  echo "[entrypoint] Waiting for PostgreSQL readiness..."
  python - <<'PY'
import os
import sys
import time
from sqlalchemy import create_engine, text

db_url = os.getenv("DATABASE_URL", "").strip()
if not db_url:
    print("[entrypoint] ERROR: DATABASE_URL is not set.", file=sys.stderr)
    sys.exit(1)

engine = create_engine(db_url, pool_pre_ping=True, future=True)
for attempt in range(1, 31):
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        print("[entrypoint] PostgreSQL is ready.")
        break
    except Exception as exc:
        if attempt == 30:
            print(f"[entrypoint] ERROR: PostgreSQL unavailable after 30 attempts: {exc}", file=sys.stderr)
            sys.exit(1)
        time.sleep(1)
PY

  echo "[entrypoint] Running Alembic migrations (upgrade head)..."
  alembic upgrade head
else
  echo "[entrypoint] Skipping migrations (RUN_MIGRATIONS=false)."
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
