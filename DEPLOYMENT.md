# LedgerGuard Cloud Deployment Guide

This guide covers moving LedgerGuard from local Docker Compose to a production HTTPS environment (Google Cloud Run, Render, Railway, or AWS ECS/App Runner).

---

## 1. Provision Managed Infrastructure

1. **Managed PostgreSQL (16–18 recommended)**
   - Create a dedicated database (e.g., `ledgerguard_db`).
   - Record the SQLAlchemy connection string using the `psycopg2` driver:
     ```text
     postgresql+psycopg2://<USER>:<URL_ENCODED_PASSWORD>@<HOST>:5432/<DB>?sslmode=require
     ```
   - *Note*: `backend/alembic/env.py` creates the SQLAlchemy engine directly from `DATABASE_URL`, so URL-encoded characters like `%40` work without ConfigParser errors.

2. **Managed Redis (7+ recommended)**
   - Provision a TLS Redis instance (Upstash, Redis Cloud, Memorystore, ElastiCache, or Render Key Value).
   - Record `REDIS_URL` (e.g., `rediss://default:<PASSWORD>@<HOST>:6379/0`).
   - If you deploy initially without Redis, set `REDIS_ENABLED=false` and `RATE_LIMIT_ENABLED=false` — the API continues serving normally with `X-Cache: BYPASS`.

3. **Persistent Object Storage Note (Important for Stateless Containers)**
   - Locally, uploaded CSV/PDFs persist in the Docker named volume `ledgerguard_uploads:/app/uploads`.
   - On stateless platforms (Cloud Run, ephemeral dynos), mount a persistent volume (e.g., Render Disk / Cloud Run GCS FUSE) at `/app/uploads`, or swap disk storage in `ingestion/service.py` for S3/GCS when scaling to multiple replicas.

---

## 2. Environment Variables

### Backend Service (`backend/Dockerfile`)

| Variable | Required | Production Example / Notes |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | `postgresql+psycopg2://...` (from Secret Manager) |
| `JWT_SECRET_KEY` | Yes | Generate 48+ random bytes: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `JWT_ALGORITHM` | No | `HS256` (default) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | `15` |
| `REFRESH_TOKEN_EXPIRE_DAYS` | No | `7` |
| `CORS_ORIGINS` | Yes | Exact HTTPS frontend origin(s), comma-separated (e.g., `https://app.yourdomain.com`) — **no trailing slash** |
| `AUTO_CREATE_TABLES` | Yes | `false` (always manage schema with Alembic) |
| `RUN_MIGRATIONS` | No | `true` for single-replica deploys; set `false` when running migrations as a separate CI/CD release job |
| `REDIS_URL` | If enabled | `rediss://...` |
| `REDIS_ENABLED` | No | `true` (or `false` if running without Redis) |
| `REDIS_CACHE_TTL_SECONDS` | No | `45` |
| `RATE_LIMIT_ENABLED` | No | `true` |
| `GOOGLE_CLIENT_ID` | For OAuth | `<client-id>.apps.googleusercontent.com` |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | Optional | Leave blank for deterministic fallback |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional | Secondary LLM fallback |
| `LLM_TIMEOUT_SECONDS` | No | `15` |
| `PORT` | Platform | Automatically injected by Cloud Run / Render / Railway (defaults to `8000`) |

### Frontend Service (`frontend/Dockerfile`)

**Build-time args** (`NEXT_PUBLIC_*` are embedded during `npm run build`!):

| Build Arg | Required | Production Example |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_API_URL` | Yes | `https://api.yourdomain.com` (**no trailing slash**) |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | For OAuth | Must match backend `GOOGLE_CLIENT_ID` |

> Changing `NEXT_PUBLIC_API_URL` or `NEXT_PUBLIC_GOOGLE_CLIENT_ID` requires **rebuilding** the frontend container image, not just restarting it.

---

## 3. Running Alembic Migrations

### Single-instance deploy
Keep `RUN_MIGRATIONS=true`. `backend/docker-entrypoint.sh` waits for PostgreSQL (`SELECT 1`), runs `alembic upgrade head`, and then starts Uvicorn with `exec`.

### Multi-replica / zero-downtime deploy (recommended)
1. Set `RUN_MIGRATIONS=false` on the web service.
2. Run a one-off migration job before rolling out new traffic:
   ```bash
   alembic upgrade head
   ```
3. Verify revision matches `0003_phase3_agent_runs`:
   ```bash
   alembic current
   ```

---

## 4. Platform Quick Guides

- **Google Cloud Run**:
  1. Push backend & frontend images to Artifact Registry (passing `--build-arg NEXT_PUBLIC_API_URL=...` for frontend).
  2. Inject `DATABASE_URL`, `JWT_SECRET_KEY`, and `REDIS_URL` from **Secret Manager**.
  3. Set backend health check path to `/api/v1/health`.
  4. Configure VPC connector / Private IP if using Cloud SQL or Memorystore.
- **Render / Railway**:
  1. Connect the GitHub repository and create 2 Docker services pointing to `backend/Dockerfile` and `frontend/Dockerfile` (with respective root directories `backend` and `frontend`).
  2. Attach managed PostgreSQL and Redis plugins, copy connection strings into backend env vars (`postgresql+psycopg2://...` prefix for SQLAlchemy).
  3. Configure frontend Docker build args (`NEXT_PUBLIC_API_URL` pointing to the backend's live HTTPS URL).
- **AWS (ECS Fargate / App Runner)**:
  1. Use RDS PostgreSQL + ElastiCache Redis inside private subnets.
  2. Store secrets in AWS Secrets Manager / SSM Parameter Store.
  3. Point ALB target group health check to `GET /api/v1/health` (accepts HTTP `200`).

---

## 5. Google OAuth Production Checklist

Before opening Google Sign-In to external users:

1. Open **Google Cloud Console → Google Auth Platform → Branding / Audience**.
2. Switch **Publishing status** from **`Testing`** to **`In production`** (otherwise only manually listed test users can sign in).
3. Open **Clients → Your OAuth 2.0 Web Client**:
   - Under **Authorized JavaScript origins**, add your exact live HTTPS frontend origin (e.g., `https://app.yourdomain.com`). Keep `http://localhost:3000` only if you still use that client for local dev (better: use a separate dev client).
   - Ensure no trailing slashes are included in origin URLs.
4. Confirm both backend `GOOGLE_CLIENT_ID` and frontend build arg `NEXT_PUBLIC_GOOGLE_CLIENT_ID` match the exact client ID.

---

## 6. Post-Deploy Verification Checklist

1. `GET https://api.yourdomain.com/api/v1/health` returns HTTP `200` with `"status": "ok"`, `"postgres": {"status": "up"}`, and `"redis": {"status": "up"}`.
2. Sign up / sign in on `https://app.yourdomain.com/login` (verify no CORS errors in DevTools and `X-Cache` / `X-RateLimit-*` headers are visible).
3. Upload `backend/samples/sample_transactions.csv`, click **Run Compliance Scan**, and confirm `8` scanned (`5` auto-approved, `3` flagged & paused, `6` flags created).
4. Review one flag in **Review Queue** and verify `Audit Logs` and `Agent Runs` update immediately with `Cache: MISS` → `HIT`.
5. Confirm `GET https://app.yourdomain.com/dashboard` redirects to `/login` when logged out.
