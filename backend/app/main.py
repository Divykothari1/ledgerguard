"""LedgerGuard FastAPI entrypoint."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

from app.core import RateLimitMiddleware, close_redis_client, health_router  # noqa: E402
from app.db import Base, engine  # noqa: E402
from app.modules.auth import router as auth_router  # noqa: E402
from app.modules.ingestion import router as ingestion_router  # noqa: E402
from app.modules.compliance import router as compliance_router  # noqa: E402


def _get_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:3000")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if os.getenv("AUTO_CREATE_TABLES", "false").lower() == "true":
        Base.metadata.create_all(bind=engine)
    try:
        yield
    finally:
        close_redis_client()


app = FastAPI(
    title="LedgerGuard API",
    version="0.1.0",
    lifespan=lifespan,
)

# Register RateLimitMiddleware before CORSMiddleware so 429 responses still carry CORS headers.
app.add_middleware(RateLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "X-Cache",
        "Retry-After",
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
    ],
)

app.include_router(health_router)
app.include_router(auth_router)
app.include_router(ingestion_router)
app.include_router(compliance_router)


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "ledgerguard-api"}
