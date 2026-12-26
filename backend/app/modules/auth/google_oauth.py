"""Server-side Google ID token verification using ``google-auth``."""

from __future__ import annotations

import os
from dataclasses import dataclass

from google.auth.exceptions import GoogleAuthError as GoogleLibAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

VALID_GOOGLE_ISSUERS = frozenset({"accounts.google.com", "https://accounts.google.com"})


class GoogleAuthError(Exception):
    """Base error raised when Google ID token verification fails."""


class GoogleAuthConfigError(GoogleAuthError):
    """Raised when ``GOOGLE_CLIENT_ID`` is missing or unconfigured."""


@dataclass(frozen=True, slots=True)
class GoogleUserInfo:
    """Verified identity claims extracted from a Google ID token."""

    sub: str
    email: str
    email_verified: bool
    full_name: str


def verify_google_id_token(
    token: str, *, client_id: str | None = None
) -> GoogleUserInfo:
    """Verify a Google Identity Services ID token against Google's public keys.

    Raises:
        GoogleAuthConfigError: If ``GOOGLE_CLIENT_ID`` is not set.
        GoogleAuthError: If the token is invalid, expired, or unverified.
    """
    resolved_client_id = (
        client_id if client_id is not None else os.getenv("GOOGLE_CLIENT_ID", "")
    ).strip()
    if not resolved_client_id:
        raise GoogleAuthConfigError("GOOGLE_CLIENT_ID is not configured on the server.")

    if not token or not token.strip():
        raise GoogleAuthError("Google ID token must be non-empty.")

    try:
        claims = google_id_token.verify_oauth2_token(
            token.strip(),
            google_requests.Request(),
            audience=resolved_client_id,
        )
    except (ValueError, GoogleLibAuthError) as exc:
        raise GoogleAuthError("Invalid or expired Google ID token.") from exc

    issuer = claims.get("iss")
    if issuer not in VALID_GOOGLE_ISSUERS:
        raise GoogleAuthError("Google ID token has an invalid issuer.")

    sub = claims.get("sub")
    email = claims.get("email")
    email_verified = claims.get("email_verified")

    if not isinstance(sub, str) or not sub.strip():
        raise GoogleAuthError("Google ID token is missing a valid 'sub' claim.")
    if not isinstance(email, str) or not email.strip():
        raise GoogleAuthError("Google ID token is missing an email claim.")
    if email_verified is not True:
        raise GoogleAuthError("Google account email must be verified.")

    normalized_email = email.strip().lower()
    raw_name = claims.get("name")
    full_name = (
        raw_name.strip()
        if isinstance(raw_name, str) and raw_name.strip()
        else normalized_email.split("@", maxsplit=1)[0]
    )

    return GoogleUserInfo(
        sub=sub.strip(),
        email=normalized_email,
        email_verified=True,
        full_name=full_name,
    )
