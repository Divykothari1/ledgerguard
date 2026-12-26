"""Lazy, fault-tolerant Redis client factory with short timeouts."""

from __future__ import annotations

import logging
import os
import time
from typing import Any

import redis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

DEFAULT_REDIS_URL = "redis://localhost:6379/0"
REDIS_SOCKET_TIMEOUT_SECONDS = 1.0

_client: Any | None = None
_client_url: str | None = None
_client_override: Any | None = None
_override_active: bool = False


def is_redis_enabled() -> bool:
    raw = os.getenv("REDIS_ENABLED", "true").strip().lower()
    return raw not in ("false", "0", "no", "off")


def get_redis_url() -> str:
    return (os.getenv("REDIS_URL") or DEFAULT_REDIS_URL).strip()


def set_redis_client_override(client: Any | None) -> None:
    """Inject a fake/mock Redis client (or None to simulate offline) for tests."""
    global _client_override, _override_active
    _client_override = client
    _override_active = True


def reset_redis_client() -> None:
    """Clear override and close any active pooled client."""
    global _override_active, _client_override
    _override_active = False
    _client_override = None
    close_redis_client()


def get_redis_client() -> Any | None:
    """Return a lazily initialized Redis client, or None when disabled/invalid."""
    if not is_redis_enabled():
        return None
    if _override_active:
        return _client_override

    global _client, _client_url
    url = get_redis_url()
    if _client is not None and _client_url == url:
        return _client

    if _client is not None:
        close_redis_client()

    try:
        _client = redis.Redis.from_url(
            url,
            decode_responses=True,
            socket_connect_timeout=REDIS_SOCKET_TIMEOUT_SECONDS,
            socket_timeout=REDIS_SOCKET_TIMEOUT_SECONDS,
            retry_on_timeout=False,
            health_check_interval=30,
        )
        _client_url = url
        return _client
    except (RedisError, OSError, ValueError) as exc:
        logger.warning("Redis client initialization failed; degrading gracefully: %s", exc)
        _client = None
        _client_url = None
        return None


def close_redis_client() -> None:
    """Close the pooled Redis client cleanly during application shutdown."""
    global _client, _client_url
    if _client is not None:
        try:
            _client.close()
        except Exception:
            pass
    _client = None
    _client_url = None


def ping_redis() -> dict[str, Any]:
    """Probe Redis health without raising when Redis is unreachable."""
    if not is_redis_enabled():
        return {"status": "disabled", "latency_ms": None, "error": None}

    client = get_redis_client()
    if client is None:
        return {
            "status": "down",
            "latency_ms": None,
            "error": "Redis client is unavailable.",
        }

    start = time.perf_counter()
    try:
        client.ping()
        latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return {"status": "up", "latency_ms": latency_ms, "error": None}
    except (RedisError, OSError, Exception) as exc:
        logger.warning("Redis ping failed: %s", exc)
        return {"status": "down", "latency_ms": None, "error": str(exc)}
