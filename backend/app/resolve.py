"""Canonical administrator resolution.

One implementation of "does this email manage an organization, and may it
approve access requests?" — used by the join flow, the frontend resolver
probe, and audit. Backend/database is the only authority.
"""
from __future__ import annotations

from .db import get_conn


def normalize_email(email: str | None) -> str:
    return (email or "").strip().lower()


def orgs_administered_by_email(email: str | None) -> list[dict]:
    """Return ACTIVE organizations this email administers.

    Authority = an ACTIVE membership whose holder is owner or admin,
    OR whose primary role carries access_requests.approve.
    An ordinary member is NOT an administrator.
    """
    email = normalize_email(email)
    if not email:
        return []
    sql = """
    SELECT o.id AS organization_id, o.name AS organization_name, o.slug,
           p.id AS admin_user_id, p.email AS admin_email, p.full_name AS admin_name,
           m.role, m.status AS membership_status, m.primary_role_code,
           EXISTS (
             SELECT 1 FROM rbac.role_permissions rp
             WHERE rp.role_code = m.primary_role_code
               AND rp.permission_code = 'access_requests.approve'
           ) AS role_grants_approve
    FROM core.organization_memberships m
    JOIN core.organizations o ON o.id = m.organization_id
    JOIN core.profiles p ON p.id = m.profile_id
    WHERE lower(p.email) = %s
      AND m.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      AND (m.role IN ('owner','admin')
           OR EXISTS (
             SELECT 1 FROM rbac.role_permissions rp
             WHERE rp.role_code = m.primary_role_code
               AND rp.permission_code = 'access_requests.approve'))
    ORDER BY o.created_at
    """
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(sql, (email,))
        cols = [d[0] for d in cur.description]
        out = []
        for row in cur.fetchall():
            d = dict(zip(cols, row))
            for k in ("organization_id", "admin_user_id", "membership_status"):
                d[k] = str(d[k]) if d[k] else d[k]
            out.append(d)
        return out


def public_admin_orgs(email: str | None) -> list[dict]:
    """Sanitized list for the join probe (id/name/slug only)."""
    return [
        {"organization_id": a["organization_id"],
         "name": a["organization_name"],
         "slug": a["slug"],
         "admin_name": a["admin_name"]}
        for a in orgs_administered_by_email(email)
    ]


def profile_id_by_email(email: str | None) -> str | None:
    email = normalize_email(email)
    if not email:
        return None
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM core.profiles WHERE lower(email) = %s", (email,))
        r = cur.fetchone()
        return str(r[0]) if r else None
