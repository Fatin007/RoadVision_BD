"""Print a login token for a local development user, for calling the API by hand.

    python webapp/scripts/dev_token.py
    curl -H "Authorization: Bearer $(python webapp/scripts/dev_token.py)" ...

Creates the user dev@roadvision.local in your Supabase project the first time (no email
is sent), sets a new random password, and signs in. Tokens expire after about an hour.
Uses SUPABASE_URL and SUPABASE_SECRET_KEY from webapp/server/.env.
"""

import secrets
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from webapp.server.app import settings  # noqa: E402

DEV_EMAIL = "dev@roadvision.local"


def _admin_headers() -> dict:
    key = settings.supabase_secret_key()
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def _find_user_id(client: httpx.Client, base: str) -> str | None:
    page = 1
    while True:
        resp = client.get(f"{base}/auth/v1/admin/users", params={"page": page, "per_page": 200},
                          headers=_admin_headers())
        resp.raise_for_status()
        users = resp.json().get("users", [])
        for u in users:
            if (u.get("email") or "").lower() == DEV_EMAIL:
                return u["id"]
        if len(users) < 200:
            return None
        page += 1


def get_dev_token() -> str:
    base = settings.supabase_url()
    password = secrets.token_urlsafe(24)
    with httpx.Client(timeout=20) as client:
        user_id = _find_user_id(client, base)
        if user_id is None:
            resp = client.post(f"{base}/auth/v1/admin/users", headers=_admin_headers(),
                               json={"email": DEV_EMAIL, "password": password, "email_confirm": True})
        else:
            resp = client.put(f"{base}/auth/v1/admin/users/{user_id}", headers=_admin_headers(),
                              json={"password": password})
        if resp.status_code >= 300:
            raise SystemExit(f"Could not create/update the dev user ({resp.status_code}): {resp.text[:300]}")

        resp = client.post(f"{base}/auth/v1/token", params={"grant_type": "password"},
                           headers={"apikey": settings.supabase_secret_key()},
                           json={"email": DEV_EMAIL, "password": password})
        if resp.status_code != 200:
            raise SystemExit(f"Sign-in failed ({resp.status_code}): {resp.text[:300]}")
        return resp.json()["access_token"]


if __name__ == "__main__":
    try:
        print(get_dev_token())
    except RuntimeError as exc:  # missing settings
        sys.exit(str(exc))
