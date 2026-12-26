"""Redis fixed-window rate-limiting middleware for sensitive API routes."""

from __future__ import annotations

import hashlib
import logging
import os
import re
import time
from dataclasses import dataclass
from typing import Any

from fastapi.responses import JSONResponse
from redis.exceptions import RedisError
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from .redis_client import get_redis_client

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class RateLimitRule:
    rule_id: str
    method: str
    path_pattern: str | re.Pattern[str]
    limit: int
    window_seconds: int
    use_auth_token_identity: bool = False

    def matches(self, method: str, path: str) -> bool:
        if self.method != method:
            return False
        if isinstance(self.path_pattern, re.Pattern):
            return self.path_pattern.match(path) is not None
        return path == self.path_pattern


RATE_LIMIT_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule("auth_login", "POST", "/api/v1/auth/login", 10, 60, False),
    RateLimitRule("auth_register", "POST", "/api/v1/auth/register", 5, 60, False),
    RateLimitRule("auth_google", "POST", "/api/v1/auth/google", 15, 60, False),
    RateLimitRule(
        "ingestion_upload", "POST", "/api/v1/ingestion/documents/upload", 15, 60, True
    ),
    RateLimitRule("compliance_scan", "POST", "/api/v1/compliance/scan", 10, 60, True),
    RateLimitRule(
        "compliance_flag_review",
        "POST",
        re.compile(r"^/api/v1/compliance/flags/[^/]+/review$"),
        30,
        60,
        True,
    ),
)


def is_rate_limit_enabled() -> bool:
    raw = os.getenv("RATE_LIMIT_ENABLED", "true").strip().lower()
    return raw not in ("false", "0", "no", "off")


def _extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        first_ip = forwarded.split(",", maxsplit=1)[0].strip()
        if first_ip:
            return first_ip
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _resolve_subject_id(request: Request, rule: RateLimitRule) -> str:
    if rule.use_auth_token_identity:
        auth_header = request.headers.get("authorization", "").strip()
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
            if token:
                digest = hashlib.sha256(token.encode("utf-8")).hexdigest()[:16]
                return f"tok:{digest}"
    return f"ip:{_extract_client_ip(request)}"


def _find_matching_rule(method: str, path: str) -> RateLimitRule | None:
    normalized_path = path.rstrip("/") or "/"
    for rule in RATE_LIMIT_RULES:
        if rule.matches(method.upper(), normalized_path):
            return rule
    return None


def _increment_counter(
    client: Any, key: str, window_seconds: int
) -> tuple[int, int]:
    """Increment fixed-window counter and return (count, ttl_seconds)."""
    count = int(client.incr(key))
    if count == 1:
        client.expire(key, window_seconds + 2)
    return count, window_seconds


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Enforce per-IP or per-token fixed-window rate limits backed by Redis."""

    async def dispatch(self, request: Request, call_next: Any) -> Response:
        if not is_rate_limit_enabled():
            return await call_next(request)

        rule = _find_matching_rule(request.method, request.url.path)
        if rule is None:
            return await call_next(request)

        client = get_redis_client()
        if client is None:
            return await call_next(request)

        now = time.time()
        window_start = int(now // rule.window_seconds) * rule.window_seconds
        reset_at = window_start + rule.window_seconds
        retry_after = max(1, reset_at - int(now))

        subject_id = _resolve_subject_id(request, rule)
        redis_key = f"lg:rl:{rule.rule_id}:{subject_id}:{window_start}"

        try:
            count, _ = _increment_counter(client, redis_key, rule.window_seconds)
        except (RedisError, OSError) as exc:
            logger.warning(
                "Redis rate limiter unavailable for '%s'; allowing request: %s",
                rule.rule_id,
                exc,
            )
            return await call_next(request)

        remaining = max(0, rule.limit - count)
        rate_headers = {
            "X-RateLimit-Limit": str(rule.limit),
            "X-RateLimit-Remaining": str(remaining),
            "X-RateLimit-Reset": str(reset_at),
        }

        if count > rule.limit:
            return JSONResponse(
                status_code=429,
                content={
                    "detail": (
                        f"Rate limit exceeded ({rule.limit} requests per "
                        f"{rule.window_seconds}s). Please retry shortly."
                    )
                },
                headers={**rate_headers, "Retry-After": str(retry_after)},
            )

        response = await call_next(request)
        for header_name, header_val in rate_headers.items():
            response.headers[header_name] = header_val
        return response
