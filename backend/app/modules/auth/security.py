"""Password hashing, JWT issuance/verification, and refresh-token hashing.

- Passwords are hashed with Argon2id via ``pwdlib[argon2]``.
- Access tokens (short-lived, default 15 min) and refresh tokens (long-lived,
  default 7 days) are signed JWTs via ``PyJWT``.
- Refresh tokens are hashed with SHA-256 before storing in Postgres so sessions
  can be looked up deterministically and revoked cleanly.

Environment variables (loaded lazily by ``SecuritySettings.from_env``):
    JWT_SECRET_KEY              Required signing secret (>= 32 chars for HS*).
    JWT_ALGORITHM               Optional JWT algorithm (default: "HS256").
    ACCESS_TOKEN_EXPIRE_MINUTES Optional access-token TTL in minutes (default: 15).
    REFRESH_TOKEN_EXPIRE_DAYS   Optional refresh-token TTL in days (default: 7).
    JWT_ISSUER                  Optional ``iss`` claim to set and verify.
    JWT_AUDIENCE                Optional ``aud`` claim to set and verify.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

import jwt
from pwdlib import PasswordHash, exceptions as pwdlib_exceptions
from pwdlib.hashers.argon2 import Argon2Hasher

TokenType = Literal["access", "refresh"]

MIN_HMAC_SECRET_LENGTH = 32
SUPPORTED_HMAC_ALGORITHMS = frozenset({"HS256", "HS384", "HS512"})
RESERVED_CLAIMS = frozenset({"sub", "type", "jti", "iat", "nbf", "exp", "iss", "aud"})

# Explicitly configure Argon2id (from pwdlib[argon2]) with no passlib/bcrypt fallback.
password_hash = PasswordHash((Argon2Hasher(),))


class SecurityError(Exception):
    """Base exception for authentication and token errors."""


class ConfigurationError(SecurityError):
    """Raised when security settings are missing or invalid."""


class InvalidTokenError(SecurityError):
    """Raised when a JWT is malformed, unsigned, or fails claim verification."""


class TokenExpiredError(InvalidTokenError):
    """Raised when a JWT's ``exp`` claim is in the past."""


def _parse_positive_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise ConfigurationError(f"{name} must be a positive integer.") from exc
    if value <= 0:
        raise ConfigurationError(f"{name} must be a positive integer.")
    return value


@dataclass(frozen=True, slots=True)
class SecuritySettings:
    """Configuration for JWT signing and verification."""

    secret_key: str
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 7
    issuer: str | None = None
    audience: str | None = None

    def __post_init__(self) -> None:
        if not self.secret_key or not isinstance(self.secret_key, str):
            raise ConfigurationError("JWT_SECRET_KEY must be set.")
        if self.algorithm == "none" or not self.algorithm:
            raise ConfigurationError("JWT_ALGORITHM must be a valid signing algorithm.")
        if (
            self.algorithm in SUPPORTED_HMAC_ALGORITHMS
            and len(self.secret_key.encode("utf-8")) < MIN_HMAC_SECRET_LENGTH
        ):
            raise ConfigurationError(
                f"JWT_SECRET_KEY must be at least {MIN_HMAC_SECRET_LENGTH} bytes "
                f"for {self.algorithm}."
            )
        if self.access_token_expire_minutes <= 0:
            raise ConfigurationError("ACCESS_TOKEN_EXPIRE_MINUTES must be > 0.")
        if self.refresh_token_expire_days <= 0:
            raise ConfigurationError("REFRESH_TOKEN_EXPIRE_DAYS must be > 0.")

    @classmethod
    def from_env(cls) -> SecuritySettings:
        """Load and validate JWT settings from environment variables."""
        issuer = (os.getenv("JWT_ISSUER") or "").strip() or None
        audience = (os.getenv("JWT_AUDIENCE") or "").strip() or None
        return cls(
            secret_key=os.getenv("JWT_SECRET_KEY", ""),
            algorithm=(os.getenv("JWT_ALGORITHM") or "HS256").strip(),
            access_token_expire_minutes=_parse_positive_int(
                "ACCESS_TOKEN_EXPIRE_MINUTES", 15
            ),
            refresh_token_expire_days=_parse_positive_int(
                "REFRESH_TOKEN_EXPIRE_DAYS", 7
            ),
            issuer=issuer,
            audience=audience,
        )


@dataclass(frozen=True, slots=True)
class IssuedRefreshToken:
    """Refresh JWT paired with the metadata to persist in Postgres.

    Send ``token`` to the client (e.g. HttpOnly cookie or response body).
    Store ``jti``, ``token_hash``, and ``expires_at`` in Postgres so sessions
    can be looked up, rotated, and revoked without storing raw tokens.
    """

    token: str
    jti: str
    token_hash: str
    expires_at: datetime


@dataclass(frozen=True, slots=True)
class TokenPair:
    """Short-lived access token and revocable refresh token issued together."""

    access_token: str
    access_expires_at: datetime
    refresh: IssuedRefreshToken
    token_type: str = "bearer"


def _resolve_settings(settings: SecuritySettings | None) -> SecuritySettings:
    return settings if settings is not None else SecuritySettings.from_env()


# ---------------------------------------------------------------------------
# Password hashing (Argon2id via pwdlib[argon2])
# ---------------------------------------------------------------------------


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    if not isinstance(password, str) or not password:
        raise ValueError("Password must be a non-empty string.")
    return password_hash.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against an Argon2id hash."""
    if not plain_password or not hashed_password:
        return False
    try:
        return password_hash.verify(plain_password, hashed_password)
    except pwdlib_exceptions.UnknownHashError:
        return False


def verify_and_update_password(
    plain_password: str, hashed_password: str
) -> tuple[bool, str | None]:
    """Verify a password and return an upgraded hash if parameters changed.

    Returns:
        ``(is_valid, updated_hash)``. If ``is_valid`` is True and
        ``updated_hash`` is not None, persist ``updated_hash`` to Postgres.
    """
    if not plain_password or not hashed_password:
        return False, None
    try:
        return password_hash.verify_and_update(plain_password, hashed_password)
    except pwdlib_exceptions.UnknownHashError:
        return False, None


# ---------------------------------------------------------------------------
# Refresh token hashing (for Postgres storage & revocation)
# ---------------------------------------------------------------------------


def hash_token(token: str) -> str:
    """Return a SHA-256 hex digest (64 chars) of a high-entropy token.

    Use this (not Argon2) for refresh tokens stored in Postgres: high-entropy
    JWTs do not need slow salted hashing, and deterministic SHA-256 allows an
    indexed ``UNIQUE`` lookup on ``token_hash``.
    """
    if not isinstance(token, str) or not token:
        raise ValueError("Token must be a non-empty string.")
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def verify_token_hash(token: str, stored_hash: str) -> bool:
    """Constant-time check comparing a raw token against a stored SHA-256 digest."""
    if not token or not stored_hash:
        return False
    expected = hash_token(token).encode("ascii")
    actual = stored_hash.strip().lower().encode("utf-8")
    return hmac.compare_digest(expected, actual)


# ---------------------------------------------------------------------------
# JWT creation and verification (PyJWT)
# ---------------------------------------------------------------------------


def _build_and_encode_token(
    subject: str,
    token_type: TokenType,
    expires_delta: timedelta,
    settings: SecuritySettings,
    *,
    extra_claims: dict[str, Any] | None = None,
) -> tuple[str, str, datetime]:
    if not isinstance(subject, str) or not subject.strip():
        raise ValueError("subject must be a non-empty string.")
    if expires_delta.total_seconds() <= 0:
        raise ValueError("expires_delta must be positive.")

    # Truncate microseconds so expires_at matches the integer JWT `exp` claim.
    now = datetime.now(timezone.utc).replace(microsecond=0)
    expires_at = now + expires_delta
    jti = str(uuid.uuid4())

    payload: dict[str, Any] = {}
    if extra_claims:
        conflicting = RESERVED_CLAIMS.intersection(extra_claims)
        if conflicting:
            names = ", ".join(sorted(conflicting))
            raise ValueError(f"extra_claims cannot override reserved claims: {names}")
        payload.update(extra_claims)

    payload.update(
        {
            "sub": subject,
            "type": token_type,
            "jti": jti,
            "iat": now,
            "nbf": now,
            "exp": expires_at,
        }
    )
    if settings.issuer:
        payload["iss"] = settings.issuer
    if settings.audience:
        payload["aud"] = settings.audience

    token = jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)
    return token, jti, expires_at


def create_access_token(
    subject: str,
    *,
    extra_claims: dict[str, Any] | None = None,
    expires_delta: timedelta | None = None,
    settings: SecuritySettings | None = None,
) -> str:
    """Create a short-lived signed access JWT (default: 15 minutes)."""
    cfg = _resolve_settings(settings)
    ttl = (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=cfg.access_token_expire_minutes)
    )
    token, _, _ = _build_and_encode_token(
        subject, "access", ttl, cfg, extra_claims=extra_claims
    )
    return token


def create_refresh_token(
    subject: str,
    *,
    session_id: str | None = None,
    extra_claims: dict[str, Any] | None = None,
    expires_delta: timedelta | None = None,
    settings: SecuritySettings | None = None,
) -> IssuedRefreshToken:
    """Create a long-lived refresh JWT (default: 7 days) with its DB hash."""
    cfg = _resolve_settings(settings)
    ttl = (
        expires_delta
        if expires_delta is not None
        else timedelta(days=cfg.refresh_token_expire_days)
    )

    claims = dict(extra_claims) if extra_claims else {}
    if session_id is not None:
        if not session_id.strip():
            raise ValueError("session_id must be a non-empty string when provided.")
        claims["sid"] = session_id

    token, jti, expires_at = _build_and_encode_token(
        subject, "refresh", ttl, cfg, extra_claims=claims
    )
    return IssuedRefreshToken(
        token=token,
        jti=jti,
        token_hash=hash_token(token),
        expires_at=expires_at,
    )


def create_token_pair(
    subject: str,
    *,
    session_id: str | None = None,
    access_claims: dict[str, Any] | None = None,
    refresh_claims: dict[str, Any] | None = None,
    settings: SecuritySettings | None = None,
) -> TokenPair:
    """Create a matching short-lived access token and revocable refresh token."""
    cfg = _resolve_settings(settings)
    access_token, _, access_expires_at = _build_and_encode_token(
        subject,
        "access",
        timedelta(minutes=cfg.access_token_expire_minutes),
        cfg,
        extra_claims=access_claims,
    )
    refresh = create_refresh_token(
        subject,
        session_id=session_id,
        extra_claims=refresh_claims,
        settings=cfg,
    )
    return TokenPair(
        access_token=access_token,
        access_expires_at=access_expires_at,
        refresh=refresh,
    )


def decode_token(
    token: str,
    *,
    expected_type: TokenType | None = None,
    settings: SecuritySettings | None = None,
) -> dict[str, Any]:
    """Verify and decode a JWT, optionally enforcing its ``type`` claim.

    Raises:
        TokenExpiredError: If the token has expired.
        InvalidTokenError: If signature, algorithm, or required claims fail.
    """
    if not isinstance(token, str) or not token.strip():
        raise InvalidTokenError("Token must be a non-empty string.")

    cfg = _resolve_settings(settings)
    decode_kwargs: dict[str, Any] = {
        "algorithms": [cfg.algorithm],
        "options": {"require": ["exp", "iat", "nbf", "sub", "jti", "type"]},
    }
    if cfg.issuer:
        decode_kwargs["issuer"] = cfg.issuer
    if cfg.audience:
        decode_kwargs["audience"] = cfg.audience

    try:
        payload = jwt.decode(token, cfg.secret_key, **decode_kwargs)
    except jwt.ExpiredSignatureError as exc:
        raise TokenExpiredError("Token has expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise InvalidTokenError("Invalid token.") from exc

    sub = payload.get("sub")
    jti = payload.get("jti")
    token_type = payload.get("type")

    if not isinstance(sub, str) or not sub.strip():
        raise InvalidTokenError("Token is missing a valid 'sub' claim.")
    if not isinstance(jti, str) or not jti.strip():
        raise InvalidTokenError("Token is missing a valid 'jti' claim.")
    if token_type not in ("access", "refresh"):
        raise InvalidTokenError("Token has an invalid 'type' claim.")
    if expected_type is not None and token_type != expected_type:
        raise InvalidTokenError(
            f"Expected '{expected_type}' token, got '{token_type}'."
        )

    return payload


def decode_access_token(
    token: str, *, settings: SecuritySettings | None = None
) -> dict[str, Any]:
    """Verify and decode an access JWT (rejects refresh tokens)."""
    return decode_token(token, expected_type="access", settings=settings)


def decode_refresh_token(
    token: str, *, settings: SecuritySettings | None = None
) -> dict[str, Any]:
    """Verify and decode a refresh JWT (rejects access tokens)."""
    return decode_token(token, expected_type="refresh", settings=settings)
