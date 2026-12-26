"""Per-user namespaced Redis read caching with SCAN-based invalidation."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import uuid
from collections.abc import Callable
from typing import Any

from fastapi import Response
from redis.exceptions import RedisError

from .redis_client import get_redis_client

logger = logging.getLogger(__name__)

DEFAULT_CACHE_TTL_SECONDS = 45
CACHE_PREFIX = "lg:cache"


def get_cache_ttl_seconds() -> int:
    raw = (os.getenv("REDIS_CACHE_TTL_SECONDS") or str(DEFAULT_CACHE_TTL_SECONDS)).strip()
    try:
        value = int(raw)
        return value if value > 0 else DEFAULT_CACHE_TTL_SECONDS
    except ValueError:
        return DEFAULT_CACHE_TTL_SECONDS


def build_cache_key(
    user_id: uuid.UUID | str,
    resource: str,
    params: dict[str, Any] | None = None,
) -> str:
    """Build deterministic tenant-isolated key: lg:cache:{user_id}:{resource}:{hash}."""
    canonical = json.dumps(params or {}, sort_keys=True, separators=(",", ":"), default=str)
    query_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]
    return f"{CACHE_PREFIX}:{user_id}:{resource}:{query_hash}"


def get_json(key: str) -> Any | None:
    """Fetch and deserialize JSON from Redis, returning None on miss or error."""
    client = get_redis_client()
    if client is None:
        return None
    try:
        raw = client.get(key)
        if raw is None:
            return None
        return json.loads(raw)
    except (RedisError, OSError, json.JSONDecodeError, TypeError) as exc:
        logger.warning("Redis cache GET failed for key '%s': %s", key, exc)
        return None


def set_json(key: str, value: Any, ttl: int | None = None) -> bool:
    """Serialize JSON and store in Redis with TTL; never raises on outage."""
    client = get_redis_client()
    if client is None:
        return False
    effective_ttl = ttl if ttl is not None else get_cache_ttl_seconds()
    try:
        payload = json.dumps(value, separators=(",", ":"), default=str)
        client.setex(key, effective_ttl, payload)
        return True
    except (RedisError, OSError, TypeError, ValueError) as exc:
        logger.warning("Redis cache SET failed for key '%s': %s", key, exc)
        return False


def invalidate_user_prefix(user_id: uuid.UUID | str) -> int:
    """Safely delete all cached keys for one user using SCAN (never KEYS *)."""
    client = get_redis_client()
    if client is None:
        return 0

    pattern = f"{CACHE_PREFIX}:{user_id}:*"
    deleted = 0
    batch: list[str] = []
    try:
        for key in client.scan_iter(match=pattern, count=100):
            batch.append(key)
            if len(batch) >= 100:
                deleted += int(client.delete(*batch))
                batch.clear()
        if batch:
            deleted += int(client.delete(*batch))
        return deleted
    except (RedisError, OSError) as exc:
        logger.warning("Redis cache invalidation failed for user '%s': %s", user_id, exc)
        return deleted


def read_through_cache(
    response: Response,
    *,
    user_id: uuid.UUID | str,
    resource: str,
    params: dict[str, Any] | None = None,
    ttl: int | None = None,
    loader: Callable[[], Any],
) -> Any:
    """Read through per-user Redis cache and set ``X-Cache: HIT | MISS | BYPASS``.

    ``loader`` should return JSON-serializable data (e.g. Pydantic ``model_dump(mode="json")``).
    """
    client = get_redis_client()
    if client is None:
        response.headers["X-Cache"] = "BYPASS"
        return loader()

    key = build_cache_key(user_id, resource, params)

    try:
        raw = client.get(key)
    except (RedisError, OSError) as exc:
        logger.warning("Redis unavailable during GET '%s'; bypassing cache: %s", key, exc)
        response.headers["X-Cache"] = "BYPASS"
        return loader()

    if raw is not None:
        try:
            cached = json.loads(raw)
            response.headers["X-Cache"] = "HIT"
            return cached
        except (json.JSONDecodeError, TypeError):
            logger.warning("Corrupted cache entry for '%s'; refreshing.", key)

    data = loader()
    stored = set_json(key, data, ttl=ttl)
    response.headers["X-Cache"] = "MISS" if stored else "BYPASS"
    return data
