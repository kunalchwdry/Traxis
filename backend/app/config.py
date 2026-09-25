"""TRAXIS backend configuration."""
import os


def _b(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


DATABASE_URL = _b("DATABASE_URL")
SUPABASE_REF = _b("SUPABASE_REF")
CORS_ORIGINS = [o.strip() for o in _b("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
AUTH_DISABLED = _b("AUTH_DISABLED", "0") in ("1", "true", "True")

JWKS_URL = f"https://{SUPABASE_REF}.supabase.co/auth/v1/.well-known/jwks.json" if SUPABASE_REF else ""
JWT_AUDIENCE = f"authenticated" if SUPABASE_REF else ""
JWT_ISSUER = f"https://{SUPABASE_REF}.supabase.co/auth/v1" if SUPABASE_REF else ""

# Operational (tenant) tables that get full CRUD behind permission checks.
CRUD_TABLES: dict[str, str] = {
    "stations": "stations",
    "locations": "locations",
    "expeditions": "expeditions",
    "expedition_phases": "expeditions",
    "personnel": "personnel",
    "member_deployments": "personnel",
    "cargo_shipments": "cargo",
    "cargo_items": "cargo",
    "assets": "assets",
    "asset_assignments": "assets",
    "inventory_items": "inventory",
    "inventory_transactions": "inventory",
    "incidents": "incidents",
    "tasks": "tasks",
}

# Read-only lists (mutations flow through admin endpoints / functions by design).
READ_TABLES: dict[str, str] = {
    "organizations": "organizations",
    "organization_memberships": "users",
    "member_station_grants": "users",
    "member_expedition_grants": "users",
    "access_requests": "access_requests",
    "invitations": "invitations",
    "audit_logs": "audit_logs",
}
