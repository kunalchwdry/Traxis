"""Immutable audit trail writer (mirrors core.audit_logs)."""
from __future__ import annotations

import psycopg2.extras

from .db import get_conn


def log(organization_id: str, profile_id: str, action: str,
        resource: str, resource_id: str | None = None,
        metadata: dict | None = None, *, result: str = "SUCCESS") -> None:
    try:
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO core.audit_logs
                    (organization_id, profile_id, action, resource, resource_id,
                     result, metadata, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, now(), now())
                """,
                (organization_id, profile_id, action, resource, resource_id,
                 result, psycopg2.extras.Json(metadata) if metadata is not None else None),
            )
            conn.commit()
    except Exception:  # audit must never break the business call
        return
