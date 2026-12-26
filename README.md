# LedgerGuard — Agentic Fintech Compliance & Audit Platform

LedgerGuard is a security-first, full-stack fintech compliance workspace built for automated transaction screening, policy-grounded risk explanation, and human-in-the-loop (HITL) approval workflows with an immutable audit trail.

Finance teams upload transaction CSV ledgers, invoice PDFs, and internal policy PDFs. Deterministic `Decimal` compliance rules evaluate every transaction inside a durable **LangGraph `StateGraph`** workflow — auto-approving clean rows and pausing flagged disbursements for analyst review (`approve`, `reject`, or `escalate`).

---

## Architecture

```text
+-----------------------+        HTTPS / Bearer JWT        +-----------------------------------------+
|   Next.js 15 App      |  ----------------------------->  |          FastAPI Backend (Py 3.12)      |
|  TypeScript + TW v4   |  <-----------------------------  |  CORSMiddleware (exposes X-Cache, 429)  |
|  Single-flight 401    |   JSON + X-Cache + Retry-After   |  RateLimitMiddleware (Redis fixed win)  |
|  Refresh Lock         |                                  +----+---------------+---------------+----+
+-----------------------+                                       |               |               |
                                                                v               v               v
                                                    +---------------+  +---------------+  +--------------------+
                                                    | PostgreSQL 18 |  |    Redis 7    |  |  LangGraph Engine  |
                                                    | SQLAlchemy 2  |  | Per-user cache|  |  4-node StateGraph |
                                                    | Alembic 0001-3|  | SCAN inval.   |  |  HITL pause/resume |
                                                    | Numeric(14,2) |  | Graceful deg. |  |  pypdf Policy RAG  |
                                                    +---------------+  +---------------+  |  Optional LLM:     |
                                                                                          |  OR -> Gemini ->   |
                                                                                          |  Deterministic     |
                                                                                          +--------------------+
```

---

## Feature Matrix (Phases 1–5)

| Phase | Scope | Key Highlights |
| :--- | :--- | :--- |
| **Phase 1** | **Plug-and-Play Auth** | `pwdlib[argon2]` Argon2id hashing (no `passlib`/`bcrypt`), `PyJWT` 15m access + 7d refresh tokens stored SHA-256 hashed in Postgres, rotation + reuse detection, server-side Google OAuth ID token verification, `require_role` RBAC. |
| **Phase 2** | **Ingestion & Schema** | Alembic migrations (`0001`–`0002`), SQLAlchemy 2.0 `documents`, `transactions` (`NUMERIC(14,2)`), `compliance_flags`, append-only `audit_logs`, SHA-256 duplicate prevention, `%PDF-` magic-byte check, 10 MB cap, safe UUID storage, `BigInt` INR formatting on Next.js dashboard. |
| **Phase 3** | **Agentic Core & HITL** | Migration `0003` (`compliance_runs` with durable `JSONB` snapshots), 5 deterministic `Decimal` rules (`LG-POL-001`–`004`), `pypdf` policy PDF retrieval, optional `OpenRouter → Gemini → deterministic` `httpx` reasoning, 4-node LangGraph `StateGraph`, multi-flag-safe HITL Review Queue & Agent Runs inspector UI. |
| **Phase 4** | **Redis & Hardening** | Fault-tolerant `redis-py` client (1s timeouts), tenant-isolated `lg:cache:{user_id}:*` caching (`X-Cache: HIT | MISS | BYPASS`), `SCAN`-based invalidation, HTTP `429` fixed-window rate limiting with `Retry-After`, `/api/v1/health` probe, single-flight refresh lock, live System Health & Cache pills. |
| **Phase 5** | **Docker & Deploy** | Lean non-root multi-stage Dockerfiles (`python:3.12-slim` + `node:22-alpine` standalone), LF `docker-entrypoint.sh` running `alembic upgrade head`, 4-service `docker-compose.yml` (`postgres:18-alpine`, `redis:7-alpine`, `backend`, `frontend`), deployment runbook. |

---

## Repository Structure

```text
ledgerguard/
├── .env.docker.example            # Safe Compose environment template
├── docker-compose.yml             # Local production stack (Postgres 18, Redis 7, API, Web)
├── DEPLOYMENT.md                  # Cloud deployment & Google OAuth production checklist
├── README.md
├── backend/
│   ├── Dockerfile                 # Multi-stage python:3.12-slim (non-root appuser)
│   ├── docker-entrypoint.sh       # LF script: waits for Postgres, runs Alembic, exec uvicorn
│   ├── alembic.ini                # Dynamic .env / env var loading (safe for %40)
│   ├── requirements.txt           # Pinned UTF-8 dependencies (no BOM)
│   ├── alembic/versions/          # 0001 auth baseline, 0002 fintech, 0003 agent runs
│   ├── samples/                   # sample_transactions.csv (8 INR vendor rows w/ duplicate)
│   └── app/
│       ├── main.py                # FastAPI entrypoint, CORS, RateLimitMiddleware
│       ├── db.py                  # SQLAlchemy 2.0 engine & session dependency
│       ├── core/                  # redis_client.py, cache.py, rate_limit.py, health.py
│       └── modules/
│           ├── auth/              # Plug-and-play reusable auth module + README
│           ├── ingestion/         # Upload validation, CSV Decimal parser, audit logs
│           └── compliance/        # Deterministic rules, policy RAG, LLM fallback, LangGraph
└── frontend/
    ├── Dockerfile                 # Multi-stage node:22-alpine (Next.js standalone, non-root)
    ├── next.config.ts             # output: "standalone"
    ├── app/                       # /, /login, /signup, protected /dashboard
    ├── components/dashboard/      # Header, KPIs, Upload, Review Queue, Agent Runs, Tabs, Pills
    └── lib/                       # auth/ (single-flight lock), ingestion/, compliance/, system/
```

---

## Quick Start

### Option A: Docker Compose (Local Production Stack)

1. Copy the Docker template and set a strong `JWT_SECRET_KEY`:
   ```powershell
   Copy-Item .env.docker.example .env.docker
   # Generate a secret:
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
2. Build and start all 4 services (uses host ports `5433` for Postgres and `6380` for Redis by default so it won't collide with native local services):
   ```powershell
   docker compose --env-file .env.docker up --build -d
   ```
3. Verify:
   - API health probe: `http://localhost:8000/api/v1/health`
   - OpenAPI docs: `http://localhost:8000/docs`
   - Web dashboard: `http://localhost:3000/dashboard`

### Option B: Local Development (Non-Docker)

1. **Backend**:
   ```powershell
   cd backend
   Copy-Item .env.example .env    # Set DATABASE_URL and JWT_SECRET_KEY
   .\.venv\Scripts\alembic.exe upgrade head
   .\.venv\Scripts\uvicorn.exe app.main:app --reload
   ```
   *(Optional local Redis: `docker run -d --name ledgerguard-redis -p 6379:6379 redis:7-alpine`. App degrades gracefully to `X-Cache: BYPASS` if Redis is stopped.)*

2. **Frontend**:
   ```powershell
   cd frontend
   Copy-Item .env.example .env.local
   npm install
   npm run dev
   ```

---

## API Surface

| Area | Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :---: | :--- |
| Health | `GET` | `/api/v1/health` | Public | Postgres + Redis probe (`ok` / `degraded` / `error` `503`) |
| Auth | `POST` | `/api/v1/auth/register` | Public | Argon2id signup (`5 / 60s` rate limit) |
| Auth | `POST` | `/api/v1/auth/login` | Public | Email/password login (`10 / 60s` rate limit) |
| Auth | `POST` | `/api/v1/auth/google` | Public | Server-side Google ID token verify (`15 / 60s`) |
| Auth | `POST` | `/api/v1/auth/refresh` | Refresh JWT | Rotating refresh token w/ reuse detection |
| Auth | `POST` | `/api/v1/auth/logout` | Body | Revokes single session or `all_sessions: true` |
| Auth | `GET` | `/api/v1/auth/me` | Bearer JWT | Returns current authenticated user |
| Ingestion | `POST` | `/api/v1/ingestion/documents/upload` | Bearer JWT | CSV/PDF upload, 10 MB cap, SHA-256 dedup (`15 / 60s`) |
| Ingestion | `GET` | `/api/v1/ingestion/documents` | Bearer JWT | Cached per user (`X-Cache`) |
| Ingestion | `GET` | `/api/v1/ingestion/transactions` | Bearer JWT | Filters + pagination, cached per user (`X-Cache`) |
| Ingestion | `GET` | `/api/v1/ingestion/audit-logs` | Bearer JWT | Append-only audit trail, cached per user (`X-Cache`) |
| Compliance | `POST` | `/api/v1/compliance/scan` | Bearer JWT | Launches LangGraph scan (`10 / 60s`) |
| Compliance | `GET` | `/api/v1/compliance/runs` | Bearer JWT | Durable `compliance_runs` inspector, cached (`X-Cache`) |
| Compliance | `GET` | `/api/v1/compliance/flags` | Bearer JWT | Enriched flags + advisory reasoning, cached (`X-Cache`) |
| Compliance | `POST` | `/api/v1/compliance/flags/{flag_id}/review` | Bearer JWT | Resumes HITL workflow (`30 / 60s`) |

---

## Security Highlights

- **No floating-point money math**: PostgreSQL `NUMERIC(14, 2)` + Python `Decimal` backend + `BigInt` minor-unit INR formatting frontend.
- **Upload hardening**: Extension + MIME + `%PDF-` magic-byte verification, 10 MB chunked cap, path-traversal sanitization, random UUID filenames on disk, and per-user SHA-256 deduplication (`409 Conflict`).
- **Tenant isolation**: Every SQL query and Redis cache key (`lg:cache:{user_id}:*`) is strictly scoped to `current_user.id`.
- **Safe invalidation & graceful fallback**: Uses Redis `SCAN` (never `KEYS *`) and degrades cleanly to PostgreSQL when Redis is offline.
- **Container hygiene**: Non-root runtime users (`appuser` / `nextjs`), UTF-8 BOM-free pinned `requirements.txt`, zero committed secrets (`.env`, `.env.local`, `.env.docker`, and `backend/uploads/` are all gitignored).
- **Reusable auth module**: `backend/app/modules/auth/` stays decoupled from domain logic — see [auth/README.md](backend/app/modules/auth/README.md).

For production deployment steps (Cloud Run, Render, Railway, AWS, managed Postgres/Redis, and Google OAuth publishing), see [DEPLOYMENT.md](DEPLOYMENT.md).
