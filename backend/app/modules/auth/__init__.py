"""Plug-and-play FastAPI authentication module."""

from .dependencies import get_current_user, require_role
from .models import AuthProvider, RefreshToken, User, UserRole
from .router import router

__all__ = [
    "AuthProvider",
    "RefreshToken",
    "User",
    "UserRole",
    "get_current_user",
    "require_role",
    "router",
]
