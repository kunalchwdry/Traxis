# DATABASE HANDOFF — for the next coding agent

> Read this before touching anything data-related. TRAXIS ships with a **complete, validated
> database specification** and **no live database**. Do not claim Supabase is configured. Do not
> create fake credentials, URLs, anon/service keys or connection strings. Do not replace the
> specified database with another engine (no SQLite etc.).
>
> Current status: **DATABASE SPECIFICATION READY · DATABASE INTEGRATION PENDING**

---

## 1. What exists (canonical source of truth)

```
database/
├── schema.json          CANONICAL — 27 tables: columns, types, nullability, defaults, PK/FK,
│                        indexes, constraints, table descriptions.
├── permissions.json     CANONICAL — roles, permission catalog (resource.action), role→permission matrix.
├── rls.json             CANONICAL — per-table RLS policies (SELECT/INSERT/UPDATE/DELETE) incl. grant tables.
├── seed.json            CANONICAL — reference data only (roles, permissions, safe statuses, categories).
├── migrations/
│   ├── README.md
│   ├── 001_initial_schema.sql      core + logistics + assets + inventory + incidents/tasks
│   ├── 002_rbac.sql                profiles/roles/permissions matrix + seeded catalogs
│   ├── 003_organization_access.sql memberships, grants, access_requests, invitations, RLS policies
│   └── 004_audit_tasks.sql         audit_logs (append-only) + tasks
└── tools/
    ├── generate.py                 derives SQL + seed + frontend typed layer from the JSON
    └── smoke_test_local_pg.sql     RLS behavioural smoke test for a local Postgres
```

Rule: **JSON is canonical. SQL, seed and `frontend/src/lib/gen/*` are derived.** If you change the
schema, edit the JSON, re-run the generator, and re-verify. Never let SQL drift from the JSON .

---

## 2. Schema spec shape (`schema.json`)

```jsonc
{
  "database": "postgresql",
  "platform": "supabase",
  "version": 1,
  "tables": [
    {
      "name": "stations",
      "description": "...",
      "columns": [
        { "name": "id",          "type": "uuid",    "nullable": false, "default": "gen_random_uuid()", "primary_key": true },
        { "name": "organization_id", "type": "uuid", "nullable": false, "references": "organizations.id" },
        { "name": "name",        "type": "text",    "nullable": false },
        { "name": "status",      "type": "text",    "nullable": false, "default": "'PLANNED'", "enum": ["PLANNED", ...] }
      ],
      "primary_key": ["id"],
      "foreign_keys": [...],
      "indexes": [...],
      "constraints": [...]
    }
  ]
}
```

- Every major table: `id uuid pk`, `created_at`, `updated_at`, plus `organization_id` on every
  organization-owned table (the tenant boundary).
- Every column needs: name, type, nullable, default, primary_key, unique, references.
- Enum-ish columns are `text` + CHECK/enum list in `constraints` so the frontend can consume the
  same constants.

---

## 3. Table groups (27 tables)

| Group | Tables |
|---|---|
| Core / tenant | `profiles`, `organizations`, `stations`, `expeditions`, `expedition_phases`, `locations`, `personnel`, `member_deployments` |
| Cargo | `cargo_shipments`, `cargo_items` |
| Assets | `assets`, `asset_assignments` |
| Inventory | `inventory_items`, `inventory_transactions` |
| Ops | `incidents`, `tasks` |
| RBAC | `roles`, `permissions`, `role_permissions`, `role_assignments`, `permission_grants` |
| Access | `organization_memberships`, `member_station_grants`, `member_expedition_grants`, `access_requests`, `invitations` |
| Audit | `audit_logs` |

Expedition lifecycle is data, not just UI: `expedition_phases` records each of the 13 phases
(planning → … → reporting) with its own status, so lifecycle state is queryable.

---

## 4. RBAC & permissions model

- Permission = `"resource.action"`, e.g. `expeditions.update`, `cargo.read`, `incidents.escalate`.
- Roles seeded: `MAIN_ADMIN`, `EXPEDITION_INCHARGE`, `STATION_INCHARGE`, `LOGISTICS_OFFICER`,
  `ASSET_MANAGER`, `PERSONNEL_OFFICER`, `VIEWER`, `CUSTOM`.
- Membership row carries role kind (`owner|admin|member`), primary role code, and
  `station_scope`/`expedition_scope` = `ALL | RESTRICTED` (+ `NONE` where applicable).
  RESTRICTED memberships are backed by grant rows (`member_station_grants` / `member_expedition_grants`).
- Effective permission for a member = base role permissions **±** organization-level grants/role
  assignments. Custom (limited-admin) members are modeled with explicit `permission_grants`.
- Seed contains zero user accounts and zero passwords. Demo identities live only in the frontend
  seed (`frontend/src/lib/demo/seed.ts`) and must never be copied into DB seed files.

---

## 5. RLS model (`rls.json`, migrations 003 + 004)

Authorization helpers (SQL functions) encode membership + role + scope + direct grants and are used
by every policy. Per-table policies exist for organization-owned tables; protected tables never use
`USING (true)`.

Key behaviours (all implemented in the smoke test, all must hold on the live DB):

- Member can `SELECT` rows of their own organization; station/expedition scoped members only see
  rows within their RESTRICTED grants (or organization-wide when scope = ALL).
- `INSERT` is filtered by `WITH CHECK` policies; violations raise an error.
- `UPDATE`/`DELETE` silently affect zero rows when no policy row matches (policy filtering) —
  assert with row-counts, not exceptions.
- `audit_logs`: INSERT-only; UPDATE/DELETE always denied; rows are written by application code
  (and later by DB triggers/helpers where beneficial).
- Join requests and invitations must never be self-approved and never grant privileges until an
  admin acts; invitations are issued through `security definer` helper functions that run their own
  permission check (see 003) so callers cannot forge rows.
- Prefer soft deactivation (`status = 'INACTIVE'/'DEACTIVATED'`) for personnel/assets/memberships;
  permanent deletion is a deliberate, permission-gated action.

Run the behavioural test locally (Postgres + `pgcrypto`), not against a live Supabase:

```bash
psql "postgres://..." -f database/tools/smoke_test_local_pg.sql
```

---

## 6. Frontend ↔ DB contract (already wired)

- `frontend/src/lib/gen/db.ts` — TS row types (`RowStations`, `RowExpeditionPhases`, …)
  **generated** from `schema.json` by `database/tools/generate.py`. Nullable/non-PK columns are
  typed `prop?: T | null`. Regenerate after schema edits:
  ```bash
  python3 database/tools/generate.py
  cd frontend && npx tsc -b && npm run build
  ```
- `frontend/src/lib/gen/catalog.ts` — generated reference catalogs.
- `frontend/src/lib/demo/store.ts` — in-memory demo store with the future API shape
  (`list/insert/update/remove/log`) and `useOrgRows`/`useScopedRows` hooks that already apply
  tenant + scope filtering client-side (mirrors what RLS will enforce).
- `frontend/src/lib/api/config.ts` — reads `VITE_API_URL`; exports `integrationMode()`
  (`"live" | "demo"`) and `INTEGRATION_LABEL = "DATABASE SPECIFICATION READY · DATABASE INTEGRATION PENDING"`.
- `frontend/src/lib/auth.tsx` — demo auth only. It resolves memberships/roles from the same model as
  the DB. UI context can select an identity but **never grants privileges**.

---

## 7. Live integration checklist (for the agent that wires it)

1. Provision Supabase project. Do **not** invent project credentials; obtain them from the real
   account and keep them in server-side env only.
2. Run migrations in order `001 → 002 → 003 → 004`. Idempotent where practical; order is
   dependency-safe (RBAC tables exist before policies reference their helper functions).
3. Verify RLS is enabled on every organization-owned table and re-run the smoke-test semantics
   (counts, not exceptions) against the real project.
4. Stand up FastAPI (repo decision for next agent): endpoints mirror the store API; every handler
   authenticates via Supabase Auth bearer token and checks `resource.action` + org + scope *in the
   backend*; JWT `aud/role` claims are only identity, never permission.
5. Set `VITE_API_URL` on the frontend; flip data reads from `demoStore` to the API client while
   preserving row shapes (gen types). Keep DEMO DATA labels until fully verified.
6. When live and verified, update `INTEGRATION_LABEL` and this document; remove demo banners.
7. Never commit `.env`/keys; add them to `.gitignore`. Frontend ships with `.env.example` only.

---

## 8. Watch-outs for the next agent

- If the generated `db.ts` or page types disagree with the seed, the fix belongs in
  `database/tools/generate.py` or `frontend/src/lib/demo/seed.ts`, then regenerate — don't hand-tweak
  generated files.
- Schema changes must stay backward-compatible with migration numbering (add `005_…` for new work).
- `audit_logs` stays append-only. Logs are written with `demoStore.log(...)` today; server later.
- Access requests and invitations are **pending-gated**: no path auto-promotes an applicant.
- Keep reference data (statuses, roles, perms) exactly aligned between `seed.json`, the CHECK
  constraints and `frontend/src/lib/constants.ts`.
