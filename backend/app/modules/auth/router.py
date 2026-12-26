"""FastAPI router exposing /api/v1/auth endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

# Plug-and-play seam: swap this import to your host project's session dependency.
from app.db import get_db

from .dependencies import get_current_user
from .google_oauth import GoogleAuthConfigError, GoogleAuthError, verify_google_id_token
from .models import AuthProvider, RefreshToken, User, UserRole
from .schemas import (
    GoogleAuthRequest,
    LoginRequest,
    LogoutRequest,
    MessageResponse,
    RefreshTokenRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)
from .security import (
    ConfigurationError,
    InvalidTokenError,
    TokenExpiredError,
    create_token_pair,
    decode_refresh_token,
    hash_password,
    hash_token,
    verify_and_update_password,
    verify_token_hash,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def _revoke_all_user_tokens(db: Session, user_id: uuid.UUID, now: datetime) -> None:
    db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )


def _issue_and_persist_tokens(user: User, db: Session) -> TokenResponse:
    try:
        pair = create_token_pair(
            str(user.id),
            access_claims={"role": user.role, "email": user.email},
        )
    except ConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Authentication service is misconfigured.",
        ) from exc

    db.add(
        RefreshToken(
            user_id=user.id,
            jti=pair.refresh.jti,
            token_hash=pair.refresh.token_hash,
            expires_at=pair.refresh.expires_at,
        )
    )
    db.commit()
    db.refresh(user)

    return TokenResponse(
        access_token=pair.access_token,
        refresh_token=pair.refresh.token,
        token_type=pair.token_type,
        expires_at=pair.access_expires_at,
        refresh_expires_at=pair.refresh.expires_at,
        user=UserResponse.model_validate(user),
    )


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> TokenResponse:
    existing = db.execute(
        select(User).where(User.email == payload.email)
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        email=payload.email,
        full_name=payload.full_name,
        hashed_password=hash_password(payload.password),
        role=UserRole.USER.value,
        auth_provider=AuthProvider.LOCAL.value,
        is_active=True,
    )
    db.add(user)
    db.flush()

    return _issue_and_persist_tokens(user, db)


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user = db.execute(
        select(User).where(User.email == payload.email)
    ).scalar_one_or_none()

    invalid_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid email or password.",
    )
    if user is None or not user.hashed_password:
        raise invalid_exc

    is_valid, updated_hash = verify_and_update_password(
        payload.password, user.hashed_password
    )
    if not is_valid:
        raise invalid_exc

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive.",
        )

    if updated_hash is not None:
        user.hashed_password = updated_hash

    return _issue_and_persist_tokens(user, db)


@router.post("/google", response_model=TokenResponse)
def google_sign_in(
    payload: GoogleAuthRequest, db: Session = Depends(get_db)
) -> TokenResponse:
    try:
        info = verify_google_id_token(payload.id_token)
    except GoogleAuthConfigError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except GoogleAuthError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc

    user = db.execute(
        select(User).where(User.google_sub == info.sub)
    ).scalar_one_or_none()

    if user is None:
        user = db.execute(
            select(User).where(User.email == info.email)
        ).scalar_one_or_none()
        if user is not None:
            if user.google_sub is not None and user.google_sub != info.sub:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Email is already linked to a different Google account.",
                )
            user.google_sub = info.sub
            if not user.hashed_password:
                user.auth_provider = AuthProvider.GOOGLE.value
        else:
            user = User(
                email=info.email,
                full_name=info.full_name,
                hashed_password=None,
                role=UserRole.USER.value,
                auth_provider=AuthProvider.GOOGLE.value,
                google_sub=info.sub,
                is_active=True,
            )
            db.add(user)
            db.flush()

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive.",
        )

    return _issue_and_persist_tokens(user, db)


@router.post("/refresh", response_model=TokenResponse)
def refresh_session(
    payload: RefreshTokenRequest, db: Session = Depends(get_db)
) -> TokenResponse:
    try:
        claims = decode_refresh_token(payload.refresh_token)
    except TokenExpiredError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has expired.",
        ) from exc
    except InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token.",
        ) from exc
    except ConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Authentication service is misconfigured.",
        ) from exc

    now = _utcnow()
    stored = db.execute(
        select(RefreshToken).where(RefreshToken.jti == claims["jti"])
    ).scalar_one_or_none()

    if stored is None or not verify_token_hash(payload.refresh_token, stored.token_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token is invalid or unrecognized.",
        )

    # Reuse detection: revoking all active tokens mitigates stolen refresh tokens.
    if stored.revoked_at is not None:
        _revoke_all_user_tokens(db, stored.user_id, now)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has already been revoked.",
        )

    if _ensure_utc(stored.expires_at) <= now:
        stored.revoked_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has expired.",
        )

    user = db.execute(select(User).where(User.id == stored.user_id)).scalar_one_or_none()
    if user is None or not user.is_active:
        stored.revoked_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is unavailable.",
        )

    pair = create_token_pair(
        str(user.id),
        access_claims={"role": user.role, "email": user.email},
    )
    stored.revoked_at = now
    stored.replaced_by_jti = pair.refresh.jti
    db.add(
        RefreshToken(
            user_id=user.id,
            jti=pair.refresh.jti,
            token_hash=pair.refresh.token_hash,
            expires_at=pair.refresh.expires_at,
        )
    )
    db.commit()

    return TokenResponse(
        access_token=pair.access_token,
        refresh_token=pair.refresh.token,
        token_type=pair.token_type,
        expires_at=pair.access_expires_at,
        refresh_expires_at=pair.refresh.expires_at,
        user=UserResponse.model_validate(user),
    )


@router.post("/logout", response_model=MessageResponse)
def logout(
    payload: LogoutRequest, db: Session = Depends(get_db)
) -> MessageResponse:
    now = _utcnow()
    if payload.refresh_token:
        # Hash directly so users can revoke even a recently expired refresh token.
        token_hash = hash_token(payload.refresh_token)
        stored = db.execute(
            select(RefreshToken).where(RefreshToken.token_hash == token_hash)
        ).scalar_one_or_none()
        if stored is not None:
            if payload.all_sessions:
                _revoke_all_user_tokens(db, stored.user_id, now)
            elif stored.revoked_at is None:
                stored.revoked_at = now
            db.commit()

    return MessageResponse(message="Logged out successfully.")


@router.get("/me", response_model=UserResponse)
def read_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    return UserResponse.model_validate(current_user)
