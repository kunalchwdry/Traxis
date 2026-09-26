"""Postgres access (Supabase session pooler) + row helpers."""
from __future__ import annotations

import datetime as _dt
from functools import lru_cache

import psycopg2
import psycopg2.extras

from . import config

_CONN_KW = {"connect_timeout": 15}


def get_conn():
    if not config.DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not configured")
    return psycopg2.connect(config.DATABASE_URL, **_CONN_KW)


def _jsonable(v):
    if isinstance(v, _dt.datetime) or isinstance(v, _dt.date):
        return v.isoformat()
    if isinstance(v, _dt.timedelta):
        return str(v)
    if isinstance(v, memoryview) or isinstance(v, bytes):
        return v.hex()
    if isinstance(v, _dt.time):
        return v.isoformat()
    return v


def row_to_dict(cur, row) -> dict:
    names = [d[0] for d in cur.description]
    return {n: _jsonable(v) for n, v in zip(names, row)}


@lru_cache(maxsize=64)
def table_columns(table: str) -> dict[str, str]:
    """column -> data_type (lowercased) for a core.rbac table."""
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT column_name, data_type
            FROM information_schema.columns
            WHERE table_schema = 'core' AND table_name = %s
            UNION ALL
            SELECT column_name, data_type
            FROM information_schema.columns
            WHERE table_schema = 'rbac' AND table_name = %s
            """,
            (table, table),
        )
        return {r[0]: r[1] for r in cur.fetchall()}


def fmt_columns(table: str) -> list[str]:
    return sorted(table_columns(table))


def normalize_row(table: str, data: dict, *, allow_org: bool = False) -> tuple[list[str], list]:
    """Return (columns, values) for INSERT/UPDATE, restricted to real columns."""
    allowed = table_columns(table)
    out: list[tuple[str, object]] = []
    for k, v in data.items():
        if k in ("id", "created_at", "updated_at"):
            continue
        if k == "organization_id" and not allow_org:
            continue  # server always sets the caller's org
        if k not in allowed:
            continue
        out.append((k, _jsonable(v) if v is not None else None))
    return [c for c, _ in out], [v for _, v in out]
