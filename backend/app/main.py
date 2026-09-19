"""TRAXIS API — FastAPI service layer over the Supabase TRAXIS schema."""
from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from . import config
from .auth import bearer_claims, load_session
from .db import get_conn
from .routers import flows, resources

app = FastAPI(
    title="TRAXIS API",
    version="0.1.0",
    description="Integrated Polar Expedition Logistics & Asset Management — service layer. "
                "Authenticates Supabase Auth JWTs and enforces TRAXIS RBAC server-side.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Order matters: flow/literal routes (create org, resolve-admin, approvals,
# invitations, membership/org updates) must be registered BEFORE the generic
# table routers so paths like /organizations/resolve-admin are not swallowed
# by /organizations/{row_id}.
app.include_router(flows.router)
app.include_router(resources.router)


@app.get("/health", tags=["meta"])
def health():
    status_out = {"ok": False, "db": None}
    try:
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT version()")
            status_out["db"] = cur.fetchone()[0].split(" on ")[0]
            status_out["ok"] = True
    except Exception as e:  # noqa: BLE001
        status_out["error"] = str(e)[:200]
    return status_out


@app.get("/api/v1/me", tags=["meta"])
def me(request: Request):
    claims = bearer_claims(request)
    if config.AUTH_DISABLED and claims.get("session"):
        return claims["session"]
    return load_session(str(claims["sub"]))


@app.get("/api/v1/_meta/tables", tags=["meta"])
def meta_tables(request: Request):
    """Schema-aware table inventory (read-only). Any authenticated member may view."""
    try:
        claims = bearer_claims(request)
        _ = load_session(str(claims["sub"]))
    except Exception:
        if not config.AUTH_DISABLED:
            from fastapi import HTTPException
            raise HTTPException(403, "authenticated members only")
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT n.nspname, c.relname
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname IN ('core','rbac') AND c.relkind='r'
            ORDER BY n.nspname, c.relname
            """
        )
        tables = [{"schema": s, "table": t} for s, t in cur.fetchall()]
    return {"count": len(tables), "tables": tables}
