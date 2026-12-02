"""Checking Supabase login tokens sent by the website as `Authorization: Bearer <token>`."""

import logging
from dataclasses import dataclass
from functools import lru_cache

import httpx
import jwt
from fastapi import Header, HTTPException, status

from . import settings

log = logging.getLogger("roadvision.auth")

ASYMMETRIC = {"ES256", "RS256", "EdDSA"}


@dataclass
class User:
    id: str
    email: str | None = None


@lru_cache(maxsize=1)
def _jwks_client() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(settings.jwks_url(), cache_keys=True, lifespan=3600)


def _verify_with_jwks(token: str, alg: str) -> dict:
    key = _jwks_client().get_signing_key_from_jwt(token).key
    return jwt.decode(
        token,
        key,
        algorithms=[alg],
        audience="authenticated",
        issuer=f"{settings.supabase_url()}/auth/v1",
        options={"require": ["exp", "sub"]},
    )


def _verify_with_supabase(token: str) -> dict:
    """Fallback for projects that still sign tokens with a shared secret (HS256)."""
    resp = httpx.get(
        f"{settings.supabase_url()}/auth/v1/user",
        headers={"apikey": settings.supabase_secret_key(), "Authorization": f"Bearer {token}"},
        timeout=10,
    )
    if resp.status_code != 200:
        raise jwt.InvalidTokenError("rejected by Supabase")
    data = resp.json()
    return {"sub": data["id"], "email": data.get("email")}


def verify_token(token: str) -> User:
    try:
        alg = jwt.get_unverified_header(token).get("alg", "")
        claims = _verify_with_jwks(token, alg) if alg in ASYMMETRIC else _verify_with_supabase(token)
    except (jwt.PyJWTError, httpx.HTTPError, KeyError) as exc:
        log.info("rejected token: %s", type(exc).__name__)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in again: your session is invalid or expired.",
                            headers={"WWW-Authenticate": "Bearer"}) from exc
    return User(id=claims["sub"], email=claims.get("email"))


def _bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    return token.strip() if scheme.lower() == "bearer" and token.strip() else None


def current_user(authorization: str | None = Header(default=None)) -> User:
    """FastAPI dependency: the signed-in user, or 401."""
    token = _bearer(authorization)
    if token is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in to report a pothole.",
                            headers={"WWW-Authenticate": "Bearer"})
    return verify_token(token)


def optional_user(authorization: str | None = Header(default=None)) -> User | None:
    """FastAPI dependency: the signed-in user if a valid token was sent, else None."""
    token = _bearer(authorization)
    return verify_token(token) if token else None


def delete_auth_user(user_id: str) -> None:
    """Remove a user from Supabase Auth (admin API, needs SUPABASE_SECRET_KEY)."""
    key = settings.supabase_secret_key()
    resp = httpx.delete(f"{settings.supabase_url()}/auth/v1/admin/users/{user_id}",
                        headers={"apikey": key, "Authorization": f"Bearer {key}"}, timeout=15)
    if resp.status_code not in (200, 204, 404):   # 404: already gone
        raise RuntimeError(f"Supabase refused to delete the user ({resp.status_code})")
