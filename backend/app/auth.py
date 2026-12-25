"""Accounts and workspace ownership (ADR-0091).

Supabase Auth signs the gardener in. This module only answers two questions:
whose access token is this, and may that account open this workspace?
"""

import os
import threading
import time
from uuid import UUID

import httpx
import jwt
from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import get_session
from .models import Workspace

# Fixed here, never read from the token: a token must not choose how it is checked.
ALGORITHMS = ["ES256"]
KEY_LIFETIME_SECONDS = 600
# An unknown key ID may mean Supabase rotated its keys, but a caller can invent one per request.
KEY_REFRESH_INTERVAL_SECONDS = 30
TIMEOUT_SECONDS = 10


def supabase_auth_url() -> str | None:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    return f"{url}/auth/v1" if url else None


class SigningKeys:
    """The project's public signing keys, cached for at most ten minutes."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._issuer: str | None = None
        self._keys: dict[str, jwt.PyJWK] = {}
        self._loaded_at = 0.0
        self._tried_at: float | None = None

    def get(self, issuer: str, key_id: str) -> jwt.PyJWK | None:
        with self._lock:
            now = time.monotonic()
            if issuer != self._issuer:
                self._issuer, self._keys, self._tried_at = issuer, {}, None
            fresh = bool(self._keys) and now - self._loaded_at < KEY_LIFETIME_SECONDS
            if fresh and key_id in self._keys:
                return self._keys[key_id]
            if self._tried_at is not None and now - self._tried_at < KEY_REFRESH_INTERVAL_SECONDS:
                if fresh:
                    return None
                raise HTTPException(status_code=503, detail="Sign-in could not be checked. Try again shortly.")
            self._tried_at = now
            try:
                response = httpx.get(f"{issuer}/.well-known/jwks.json", timeout=TIMEOUT_SECONDS)
                response.raise_for_status()
                keys = jwt.PyJWKSet.from_dict(response.json()).keys
            except (httpx.HTTPError, ValueError, AttributeError, jwt.PyJWTError) as error:
                if fresh:
                    return None
                raise HTTPException(status_code=503, detail="Sign-in could not be checked. Try again shortly.") from error
            self._keys = {key.key_id: key for key in keys if key.key_id}
            self._loaded_at = now
            return self._keys.get(key_id)


signing_keys = SigningKeys()


def invalid_token() -> HTTPException:
    return HTTPException(status_code=401, detail="Sign in again to continue.", headers={"WWW-Authenticate": "Bearer"})


def account_from_token(token: str) -> str:
    issuer = supabase_auth_url()
    if issuer is None:
        raise invalid_token()
    try:
        key_id = jwt.get_unverified_header(token).get("kid")
        key = signing_keys.get(issuer, key_id) if isinstance(key_id, str) else None
        if key is None:
            raise invalid_token()
        claims = jwt.decode(
            token,
            key.key,
            algorithms=ALGORITHMS,
            audience="authenticated",
            issuer=issuer,
            leeway=10,
            options={"require": ["exp", "sub", "aud", "iss"]},
        )
        return str(UUID(claims["sub"]))
    except (jwt.PyJWTError, ValueError) as error:
        raise invalid_token() from error


def current_account(request: Request) -> str | None:
    """The caller's account ID, or None without a token. A bad token is an error, never "no token"."""
    header = request.headers.get("Authorization")
    if header is None:
        return None
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise invalid_token()
    return account_from_token(token.strip())


def signed_in_account(account_id: str | None = Depends(current_account)) -> str:
    if account_id is None:
        raise invalid_token()
    return account_id


def check_workspace_access(session: Session, workspace_id: str, account_id: str | None) -> None:
    """An owned workspace exists only for its owner; everyone else gets the 404 of an unknown ID."""
    owner_id = session.scalar(select(Workspace.owner_id).where(Workspace.id == workspace_id))
    if owner_id is not None and owner_id != account_id:
        raise HTTPException(status_code=404, detail="Workspace not found")


def require_workspace_access(
    workspace_id: str,
    account_id: str | None = Depends(current_account),
    session: Session = Depends(get_session),
) -> None:
    check_workspace_access(session, workspace_id, account_id)


def delete_supabase_user(account_id: str) -> None:
    """Remove the account from Supabase Auth. A user that is already gone counts as deleted."""
    auth_url = supabase_auth_url()
    secret_key = os.getenv("SUPABASE_SECRET_KEY", "").strip()
    if auth_url is None or not secret_key:
        raise HTTPException(status_code=503, detail="Account deletion is unavailable right now. Nothing was deleted.")
    try:
        response = httpx.delete(
            f"{auth_url}/admin/users/{account_id}", headers={"apikey": secret_key}, timeout=TIMEOUT_SECONDS
        )
    except httpx.HTTPError as error:
        raise HTTPException(status_code=502, detail="The account could not be deleted. Nothing was deleted. Try again.") from error
    if response.status_code != 404 and not response.is_success:
        raise HTTPException(status_code=502, detail="The account could not be deleted. Nothing was deleted. Try again.")
