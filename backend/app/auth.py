"""Supabase Auth JWT verification + TRAXIS actor/session/permission resolution."""
from __future__ import annotations

import json
import time
import urllib.request
from typing import Optional

import jwt as pyjwt
from fastapi import HTTPException, Request, status

from . import config
from .db import get_conn

# --------------------------------------------------------------------------
# JWKS (RS256 public keys) fetched from Supabase Auth, cached briefly.
# --------------------------------------------------------------------------
_jwks_cache: dict = {"keys": None, "at": 0.0}


def _jwks() -> list[dict]:
    now = time.time()
    if _jwks_cache["keys"] and now - _jwks_cache["at"] < 300:
        return _jwks_cache["keys"]
    if not config.JWKS_URL:
        return []
    try:
        with urllib.request.urlopen(config.JWKS_URL, timeout=8) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        _jwks_cache.update(keys=body.get("keys", []), at=now)
        return _jwks_cache["keys"]
    except Exception:
        return _jwks_cache["keys"] or []


def verify_token(token: str) -> dict:
    """Validate a Supabase Auth access token; return its claims."""
    if config.AUTH_DISABLED:
        # Dev smoke-test only: allow an explicit synthetic principal.
        try:
            claims = json.loads(token)
            if claims.get("sub"):
                return claims
        except Exception:
            pass
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "AUTH_DISABLED requires synthetic token")
    keys = _jwks()
    if not keys:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "jwks unavailable")
    kid = None
    try:
        unverified = pyjwt.get_unverified_header(token)
        kid = unverified.get("kid")
    except Exception:
        pass
    errors: list[str] = []
    for k in keys:
        if kid and k.get("kid") != kid:
            continue
        try:
            claims = pyjwt.decode(
                token,
                k,
                algorithms=["RS256"],
                audience=config.JWT_AUDIENCE or None,
                options={"verify_aud": bool(config.JWT_AUDIENCE)},
            )
            return claims
        except Exception as e:  # noqa: BLE001
            errors.append(str(e))
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid_token: " + " | ".join(errors[:2]))


def bearer_claims(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    if not auth.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "missing bearer token")
    return verify_token(auth.split(" ", 1)[1].strip())


# --------------------------------------------------------------------------
# TRAXIS actor model
# --------------------------------------------------------------------------
def profile_for(sub: str) -> Optional[dict]:
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id, email, full_name, title, is_active FROM core.profiles WHERE id = %s", (sub,))
        row = cur.fetchone()
        if not row:
            return None
        return {"id": str(row[0]), "email": str(row[1]), "full_name": str(row[2]),
                "title": row[3], "is_active": row[4]}


def _all_permission_codes(conn, organization_id: str) -> set[str]:
    with conn.cursor() as cur:
        cur.execute("SELECT code FROM rbac.permissions")
        return {r[0] for r in cur.fetchall()}


def effective_permissions(organization_id: str, profile_id: str, *, is_admin: bool) -> set[str]:
    """Union of: primary role perms + extra role assignments + direct grants."""
    if is_admin:
        # Owners/admins are full principals inside their organization.
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT code FROM rbac.permissions")
            return {r[0] for r in cur.fetchall()}
    sql = """
    SELECT DISTINCT rp.permission_code
    FROM rbac.role_permissions rp
    WHERE rp.organization_id IS NULL
      AND rp.role_code IN (
        SELECT m.primary_role_code FROM core.organization_memberships m
        WHERE m.organization_id = %s AND m.profile_id = %s AND m.status = 'ACTIVE'
        UNION
        SELECT ra.role_code FROM rbac.role_assignments ra
        WHERE ra.organization_id = %s AND ra.profile_id = %s
      )
    UNION
    SELECT permission_code FROM rbac.permission_grants
    WHERE organization_id = %s AND profile_id = %s
    """
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(sql, (organization_id, profile_id, organization_id, profile_id, organization_id, profile_id))
        return {r[0] for r in cur.fetchall()}


def pick_primary_org(profile_id: str) -> Optional[dict]:
    """Prefer ACTIVE owner > admin > member, newest approved_at."""
    sql = """
    SELECT m.organization_id, o.name, o.slug, m.role, m.status,
           m.primary_role_code, m.station_scope, m.expedition_scope,
           m.id AS membership_id,
           m.station_scope = 'RESTRICTED' AND EXISTS (
               SELECT 1 FROM core.member_station_grants g
               WHERE g.membership_id = m.id) AS has_stations,
           m.expedition_scope = 'RESTRICTED' AND EXISTS (
               SELECT 1 FROM core.member_expedition_grants g
               WHERE g.membership_id = m.id) AS has_exps
    FROM core.organization_memberships m
    JOIN core.organizations o ON o.id = m.organization_id
    WHERE m.profile_id = %s AND m.status = 'ACTIVE'
    ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
             m.approved_at DESC NULLS LAST
    LIMIT 1
    """
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(sql, (profile_id,))
        row = cur.fetchone()
        if not row:
            return None
        col = [d[0] for d in cur.description]
        d = dict(zip(col, row))
        for k in ("organization_id", "role", "status", "primary_role_code",
                  "station_scope", "expedition_scope"):
            d[k] = str(d[k])
        return d


def load_session(sub: str) -> dict:
    """Build the same shape the frontend Session expects (org + membership)."""
    profile = profile_for(sub)
    if not profile:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "profile_not_found")
    org = pick_primary_org(sub)
    if not org:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "no_active_membership")
    perms = sorted(effective_permissions(org["organization_id"], sub, is_admin=org["role"] in ("owner", "admin")))
    membership = {k: v for k, v in org.items() if k != "organization_id"}
    return {
        "user": profile,
        "org": {"id": org["organization_id"], "name": org["name"], "slug": org["slug"]},
        "membership": membership,
        "permissions": perms,
    }
