# Plug-and-Play Auth Module (5-Minute Integration Guide)

Drop-in FastAPI authentication module using:
- **Password hashing**: Argon2id via `pwdlib[argon2]` (no `passlib` or `bcrypt`)
- **JWTs**: `PyJWT` (15-min access token + 7-day refresh token)
- **Session revocation**: SHA-256 hashed refresh tokens in Postgres with rotation & reuse detection
- **Google OAuth**: Server-side ID token verification via `google-auth`
- **RBAC**: `get_current_user` and `require_role(...)` dependencies

## 1. Copy the folder

Copy `auth/` into your FastAPI project (for example `app/modules/auth/`).

## 2. Install dependencies

```bash
pip install fastapi sqlalchemy psycopg2-binary "pydantic[email]" "pwdlib[argon2]" PyJWT google-auth requests
```

## 3. Swap host DB imports

Update these imports to point at your project's SQLAlchemy `Base` and `get_db` session dependency:

- `models.py`: `from app.db import Base`
- `dependencies.py`: `from app.db import get_db`
- `router.py`: `from app.db import get_db`

## 4. Set environment variables

```env
JWT_SECRET_KEY=<at-least-32-random-bytes>
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=15
REFRESH_TOKEN_EXPIRE_DAYS=7
GOOGLE_CLIENT_ID=<your-google-web-client-id>   # optional until Google login is enabled
```

Generate a strong secret:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

## 5. Create tables & mount the router

```python
from fastapi import Depends, FastAPI
from app.db import Base, engine
from app.modules.auth import User, UserRole, get_current_user, require_role, router as auth_router

app = FastAPI()
app.include_router(auth_router)

# Use Alembic in production, or create_all for quickstarts:
# Base.metadata.create_all(bind=engine)

@app.get("/protected")
def protected(user: User = Depends(get_current_user)):
    return {"email": user.email, "role": user.role}

@app.get("/admin-only")
def admin_only(user: User = Depends(require_role(UserRole.ADMIN))):
    return {"admin": user.email}
```

## Endpoints (prefix: `/api/v1/auth`)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/register` | Create a local account (Argon2id) and issue tokens |
| `POST` | `/login` | Authenticate with email/password and auto-upgrade hash if needed |
| `POST` | `/google` | Verify Google ID token server-side, upsert/link user, issue tokens |
| `POST` | `/refresh` | Rotate refresh token (revokes all sessions on token reuse) |
| `POST` | `/logout` | Revoke one refresh token or `all_sessions: true` |
| `GET`  | `/me` | Return the authenticated user's profile |
