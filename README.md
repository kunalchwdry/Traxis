# TRAXIS — Integrated Polar Expedition Logistics & Asset Management System

**Smart India Hackathon 2026 · Problem Statement 26062 · MoES / NCPOR**

> **ONE EXPEDITION. ONE OPERATIONAL SYSTEM.**

TRAXIS is an operational command platform for polar-research logistics — multi-tenant,
role-governed, information-dense, and built for the full arc of an expedition:
planning → personnel → cargo → transport → stations → assets → inventory → field →
emergency → reporting.

> Team **ARCHITECTS** — “We don't just build software — we architect solutions.”

---

## Contents

1. [Status](#1-status)
2. [Capabilities](#2-capabilities)
3. [System architecture](#3-system-architecture)
4. [Joining an organization: access-request flow](#4-joining-an-organization-access-request-flow)
5. [Authorization model (RBAC)](#5-authorization-model-rbac)
6. [Database](#6-database)
7. [Repository layout](#7-repository-layout)
8. [Quickstart](#8-quickstart)
9. [Environment variables](#9-environment-variables)
10. [API surface](#10-api-surface)
11. [Security principles](#11-security-principles)
12. [Quality gates & testing](#12-quality-gates--testing)
13. [Roadmap](#13-roadmap)
14. [Interactive documentation](#14-interactive-documentation)

> The diagrams below are written in **Mermaid** — GitHub, GitLab and many Markdown viewers render
> them as live, zoomable/pannable diagrams. A fully interactive, self-contained HTML build of this
> document (collapsible sections, scrollspy navigation, rendered diagrams) ships alongside it as
> [`TRAXIS_DOCS.html`](./TRAXIS_DOCS.html).

---

## 1. Status

| Layer | Status |
|---|---|
| Schema & migrations (001 → 005) | ✅ **Applied & verified on live Supabase** — 27 tables (22 `core` + 5 `rbac`), RLS 27/27, 76 policies, 57 permissions / 8 roles / 226 role-permission grants, 16 `security.*` helpers, `auth.users → core.profiles` trigger |
| FastAPI service layer | ✅ **Built** — bearer-JWT verification, org/membership resolution, RBAC gates, generic CRUD + flow endpoints, audit trail |
| Backend integration tests | ✅ **19/19 e2e pass** against the live database (`backend/tests/flow_e2e.py`) |
| Frontend | 🟡 Demo store mode — real wiring needs `VITE_API_URL` + `VITE_SUPABASE_ANON_KEY` |
| Real JWT authentication (production) | 🟡 Wiring ready; needs backend env (Supabase project ref + session-pooler DSN) |
| Email notifications | 🟡 Provider-agnostic (Resend REST); until `EMAIL_*` is set, requests/invitations persist with `notification_status = NOT_CONFIGURED` |

Honest ground rules: no service keys, anon-key strings, Supabase URLs or invented credentials are
ever committed. `.env.example` files list variable **names** only. The frontend never holds a
`service_role` key, and `AUTH_DISABLED=1` exists **only** for local/CI synthetic-token smoke tests.

See also [`DATABASE_HANDOFF.md`](./DATABASE_HANDOFF.md) and
[`ORGANIZATION_ACCESS_FLOW_AUDIT.md`](./ORGANIZATION_ACCESS_FLOW_AUDIT.md) (end-to-end audit of the
join/approval/invitation flow).

---

## 2. Capabilities

| Module | What it does |
|---|---|
| **Dashboard** (`/`) | Mission-control telemetry: active expeditions, shipments in transit, personnel deployed, incidents, stock alerts, maintenance |
| **Expeditions** | 13-phase lifecycle timeline driving status & phase-level permissions |
| **Stations & locations** | Research stations, logistics hubs, places of interest |
| **Personnel** | Directory with designations, medical/safety flags, expedition deployments |
| **Cargo** | Shipments (sea/air/overland) + per-item handling, customs state |
| **Assets** | Vehicles, instruments, comms — condition, maintenance, assignment ledger |
| **Inventory** | Stock at stations + full transaction ledger (restock/issue/transfer/write-off), low-stock alerts |
| **Field Operations** | Live expedition monitor + emergency escalation |
| **Incidents & tasks** | Severity escalation, response tracking, assignable work items |
| **Reports** | Operational summaries with JSON/CSV export |
| **Administration** | Members, access requests, invitations, roles & permissions, audit log, org settings |

Multi-tenant by design: every organization-owned table carries `organization_id`; tenants can never
read each other. Two onboarding paths exist — **create an organization** (you become `MAIN_ADMIN`) or
**request access** to an existing one (nothing is granted automatically; an administrator decides).

---

## 3. System architecture

```mermaid
flowchart LR
    subgraph Browser["Browser"]
        UI["React SPA (Vite) — TRAXIS frontend"]
        ST["Demo store or typed API client<br/>(same row shapes)"]
    end

    subgraph Backend["FastAPI service layer"]
        RT["Routers: resources + flows"]
        AU["Auth — RS256 JWT vs Supabase JWKS"]
        ORG["Org + membership context"]
        RBP["RBAC permission gates<br/>resource.action"]
        SVC["resolve.py · email.py · audit.py · scope.py"]
    end

    subgraph Data["Supabase / PostgreSQL"]
        RL["core.* + rbac.* with RLS"]
        SUP["Supabase Auth (issues JWT)"]
        SEC["security.* helpers"]
    end

    UI --> ST
    ST -->|"Bearer &lt;JWT&gt;  /api/v1/..."| RT
    RT --> AU --> ORG --> RBP --> SVC
    SVC --> RL
    RL --> SEC
    UI -.->|"sign in"| SUP
    SUP -.->|"access token"| UI
```

The request path is always: **React → API client → FastAPI → token verification → organization
validation → RBAC → database → response**. The frontend hides affordances only; the backend + RLS
are the authority.

---

## 4. Joining an organization: access-request flow

```mermaid
sequenceDiagram
    autonumber
    participant A as Applicant (browser)
    participant API as FastAPI flows router
    participant RES as resolve.py
    participant DB as core.access_requests / memberships
    participant AD as Administrator (browser)
    participant MAIL as Email provider (optional)

    A->>API: POST /api/v1/access-requests { admin_email, suggested_role_code, ... }
    API->>RES: orgs_administered_by_email(admin_email)
    alt unknown account
        RES-->>API: 404 "No active TRAXIS administrator was found"
    else account exists but not an admin
        RES-->>API: 403 "not authorized to approve access requests"
    else admins multiple orgs and none chosen
        RES-->>API: 400 "Select the organization"
    else already a member / duplicate pending
        RES-->>API: 409
    else ok
        API->>DB: INSERT request (status=PENDING, notification_status=NOT_CONFIGURED)
        API-->>A: 200 { id, status: PENDING }
        API->>MAIL: best-effort notify admin (result stored on the row)
    end

    AD->>API: GET /api/v1/access_requests?status=PENDING  (perm access_requests.read)
    API-->>AD: pending queue
    AD->>API: POST /api/v1/access-requests/{id}/approve { role, scopes }
    API->>DB: membership ACTIVE + station/expedition grants + request APPROVED + audit row
    API-->>AD: 200 { ok }
    AD->>API: POST /api/v1/access-requests/{id}/reject { note }
    API-->>AD: 200 (decision + note persisted, audited)
```

Key invariants: no auto-approval ever; decisions are immutable and audited; email delivery never
blocks or deletes the business record (status = `SENT | FAILED | NOT_CONFIGURED` is written on the
row); the creator of an organization is the single `owner`/`MAIN_ADMIN`.

---

## 5. Authorization model (RBAC)

```mermaid
flowchart TD
    R["HTTP request"] --> V["Verify Supabase JWT (RS256, JWKS)"]
    V --> P["Load core.profiles row"]
    P --> M{"Has an ACTIVE membership<br/>in an ACTIVE organization?"}
    M -- No --> E1["403 no_active_membership"]
    M -- Yes --> C["Effective permissions =<br/>primary-role grants + role_assignments + permission_grants<br/>(owner/admin: full set)"]
    C --> G{"Can session act?<br/>permission = resource.action"}
    G -- No --> E2["403 forbidden: need resource.action"]
    G -- Yes --> S["Scope rows by station/expedition grants"] --> O["Execute + write audit_logs"]
```

- Permissions are `resource.action` strings (e.g. `cargo.create`, `access_requests.approve`,
  `invitations.revoke`). Roles: `MAIN_ADMIN`, `EXPEDITION_INCHARGE`, `STATION_INCHARGE`,
  `LOGISTICS_OFFICER`, `ASSET_MANAGER`, `PERSONNEL_OFFICER`, `VIEWER`, `CUSTOM`.
- Memberships optionally carry `station_scope` / `expedition_scope` = `ALL | NONE | RESTRICTED`;
  RESTRICTED scopes are backed by per-member grant rows.
- The UI mirrors this with `canAct(session, perm)` and renders an explicit **Access Restricted**
  state for unauthorized routes — never a blank page.

---

## 6. Database

Canonical specs in `database/` — `schema.json`, `permissions.json`, `rls.json`, `seed.json`.
Everything else (SQL migrations, seed, generated TS row types) is derived by
`database/tools/generate.py`; never hand-edit generated files.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERSHIPS : "has members"
    PROFILES ||--o{ ORGANIZATION_MEMBERSHIPS : "joins as"
    ORGANIZATION_MEMBERSHIPS ||--o{ MEMBER_STATION_GRANTS : "restricts"
    ORGANIZATION_MEMBERSHIPS ||--o{ MEMBER_EXPEDITION_GRANTS : "restricts"
    ORGANIZATIONS ||--o{ ACCESS_REQUESTS : "receives"
    ORGANIZATIONS ||--o{ INVITATIONS : "issues"
    ORGANIZATIONS ||--o{ STATIONS : "owns"
    ORGANIZATIONS ||--o{ EXPEDITIONS : "owns"
    ROLES ||--o{ ROLE_PERMISSIONS : "granted"
    PROFILES ||--o{ ROLE_ASSIGNMENTS : "extra roles"
    PROFILES ||--o{ PERMISSION_GRANTS : "direct grants"
    ORGANIZATIONS ||--o{ AUDIT_LOGS : "records"
    EXPEDITIONS ||--o{ EXPEDITION_PHASES : "phases"
```

**Migrations** (PostgreSQL, dependency-ordered, re-runnable where noted):

1. `001_initial_schema.sql` — extensions, `core`/`rbac`/`security` schemas, domain tables.
2. `002_rbac.sql` — profiles, roles/permissions/role_permissions + seeded catalog
   (57 / 8 / 226).
3. `003_organization_access.sql` — memberships, grants, access_requests, invitations, RLS
   enablement + policies, auth trigger, `security.*` functions.
4. `004_audit_tasks.sql` — `tasks`, append-only `audit_logs`, RLS.
5. `005_access_notifications.sql` — additive: resolved-admin reference + notification status on
   `access_requests` / `invitations` (idempotent `IF NOT EXISTS`; also now generated into 003 for
   fresh installs).

**RLS posture:** every organization-owned table is gated by membership role/permission functions —
never a bare `USING (true)` on protected tables; `audit_logs` are insert-only by policy.

---

## 7. Repository layout

```
/
├── README.md                   ← this file
├── TRAXIS_DOCS.html            ← interactive, self-contained docs build
├── DATABASE_HANDOFF.md         ← integration notes (must-read)
├── ORGANIZATION_ACCESS_FLOW_AUDIT.md  ← end-to-end audit of the join/approval flow
│
├── database/                   ← canonical specs (JSON) + derived artifacts
│   ├── schema.json             ← 27 tables · columns · FKs · indexes · checks
│   ├── permissions.json        ← roles · permission catalog · role→permission matrix
│   ├── rls.json                ← RLS policies per table
│   ├── seed.json               ← reference data (generated)
│   ├── migrations/             ← 001…005 (apply in order; 005 is idempotent)
│   └── tools/
│       ├── generate.py         ← regenerates SQL/seed/frontend types from JSON
│       ├── smoke_test_local_pg.sql
│       └── verify_supabase.sql ← read-only live-DB verification queries
│
├── backend/                    ← FastAPI service layer
│   ├── app/
│   │   ├── config.py           ← env-driven config + table→RBAC resource maps
│   │   ├── db.py               ← psycopg2 pooler connection, JSON row mapping
│   │   ├── auth.py             ← Supabase JWT verification + session/permission resolution
│   │   ├── resolve.py          ← canonical "who administers this org?" resolver
│   │   ├── scope.py            ← membership station/expedition scoping
│   │   ├── audit.py            ← best-effort core.audit_logs writer
│   │   ├── email.py            ← provider-agnostic notifications (Resend REST / dev)
│   │   ├── main.py             ← app + health + /api/v1/me + _meta
│   │   └── routers/
│   │       ├── resources.py    ← generic /api/v1/{table} CRUD behind permission gates
│   │       └── flows.py        ← org create, resolve-admin, requests, invitations, memberships
│   ├── tests/flow_e2e.py       ← 19-step live end-to-end suite (throwaway data)
│   ├── requirements.txt
│   └── .env.example
│
└── frontend/                   ← React + Vite + TypeScript
    ├── src/
    │   ├── main.tsx / App.tsx / types.ts
    │   ├── pages/              ← one page per module
    │   ├── components/         ← ui, table, module, guards, ErrorBoundary, layout/Shell
    │   ├── lib/
    │   │   ├── api/            ← typed client (dormant in demo mode) + config seam
    │   │   ├── auth.tsx        ← demo auth + session model
    │   │   ├── adminResolver.ts← join-form admin lookup (mirrors backend resolve.py)
    │   │   ├── rbac.ts / nav.tsx / constants.ts
    │   │   ├── gen/            ← GENERATED TS rows/catalogs (do not hand-edit)
    │   │   └── demo/           ← in-memory store shaped like the future API client
    │   └── styles/             ← global.css + space.css (dark mission-control theme)
    ├── vite.config.ts
    └── .env.example
```

---

## 8. Quickstart

### Frontend

```bash
cd frontend
npm install
npm run dev        # dev server → http://localhost:5173
npm run typecheck  # tsc -b --noEmit
npm run build      # tsc -b && vite build  (quality gate)
```

Demo mode needs no env vars. Click a demo workspace on the sign-in card to explore; the admin
account can review/approve access requests under **Administration**.

### Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# copy .env.example → .env and fill DATABASE_URL / SUPABASE_REF (see §9)
uvicorn app.main:app --reload --port 8000   # → http://localhost:8000/docs
```

**Run the end-to-end flow suite** (creates and deletes throwaway profiles/orgs only):

```bash
cd backend
export API_BASE=http://localhost:8000
export PGHOST=<pooler-host> PGPORT=5432 PGUSER=<db-user> PGPASSWORD=<password> PGDATABASE=postgres
python3 tests/flow_e2e.py        # expect: 19/19 passed
```

(`AUTH_DISABLED=1` on the dev server lets the suite use synthetic tokens — never in production.)

---

## 9. Environment variables

**Backend** (`backend/.env`):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Supabase IPv4 session-pooler DSN (`postgresql://postgres.<ref>:<pass>@aws-0-<region>.pooler.supabase.com:5432/postgres`; URL-encode `@`→`%40`, `#`→`%23`) |
| `SUPABASE_REF` | Project reference → JWKS URL + `authenticated` audience for JWT verification |
| `CORS_ORIGINS` | Comma-separated frontend origins (default `http://localhost:5173`) |
| `AUTH_DISABLED` | `1` **only** for synthetic-token local/CI smoke tests |
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_API_KEY` | Resend REST (optional). Unset ⇒ `notification_status = NOT_CONFIGURED` |

**Frontend** (`frontend/.env.local`):

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | FastAPI base URL; flips the app from demo store to the typed API client |
| `VITE_SUPABASE_URL` | Supabase project URL (real sign-in) |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon key (public client key — never the `service_role` key) |

---

## 10. API surface

Meta: `GET /health`, `GET /api/v1/me`, `GET /api/v1/_meta/tables`.

Generic resources (`GET/POST/PATCH/DELETE /api/v1/{table}[/{id}]`, permission-gated, org derived
from session, `q` search + filters, `{rows,total,limit,offset}`):
`stations, locations, expeditions, expedition_phases, personnel, member_deployments,
cargo_shipments, cargo_items, assets, asset_assignments, inventory_items,
inventory_transactions, incidents, tasks` plus read-only lists for
`organizations, organization_memberships, member_station_grants, member_expedition_grants,
access_requests, invitations, audit_logs`.

Flows (hyphenated, registered before generic routes):

| Endpoint | Purpose | Permission |
|---|---|---|
| `POST /organizations` | Create org; creator becomes owner/MAIN_ADMIN | — |
| `GET /organizations/resolve-admin?email=` | Join-form admin probe (404/403/200) | any authenticated profile |
| `POST /access-requests` | Submit join request (profile-only) | any authenticated profile |
| `POST /access-requests/{id}/approve` | Approve → ACTIVE membership + scopes | `access_requests.approve` |
| `POST /access-requests/{id}/reject` | Reject (decision + note persisted) | `access_requests.reject` |
| `PATCH /memberships/{id}` | Update role/status/scopes | `users.update` |
| `POST /invitations` · `POST /invitations/{id}/revoke` | Issue / revoke invitations | `invitations.create` / `invitations.revoke` |
| `PATCH /organizations/{org_id}` | Update org settings | `organizations.update` |

---

## 11. Security principles

- Frontend never holds `service_role` keys; Supabase anon key only, over the network.
- Org identity always derives from the session token, never from the client payload.
- Permissions enforced server-side and by RLS; UI gates mirror (`canAct`) but never authorize.
- `MAIN_ADMIN` can only exist once per org and is created at org creation — not through join
  requests; self-approval is blocked.
- Every material action writes an immutable audit row.
- No plaintext tokens: invitations store only the SHA-256 `token_hash`; notification columns store
  outcome/error, never secrets.
- Emails never fabricate a "sent" state — unconfigured providers record `NOT_CONFIGURED`.

---

## 12. Quality gates & testing

- `cd frontend && npm run typecheck && npm run build` — must pass before "done".
- `cd backend && python3 -m compileall -q app tests && python3 -c "import app.main"` — import gate.
- `backend/tests/flow_e2e.py` — live HTTP suite (19 assertions: org create, resolve-admin 404/403/
  200, join submit, duplicate 409, admin queue, approve→ACTIVE membership, permission checks,
  reject persistence, cleanup).
- `database/tools/generate.py --check` — verifies committed artifacts match the JSON specs
  (no drift).
- UI rules: no blank pages (root `ErrorBoundary`, `RequireWorkspace`, `Gate`/`ForbiddenState`),
  no infinite spinners, explicit loading/empty/error states, single API client and single auth
  module, no raw `fetch()` scattered in components.

---

## 13. Roadmap

**Live integration (next):**
1. Deploy `001 → 005` (done on the dev project; repeat for any new project) and rotate any exposed
   Supabase credentials.
2. Set backend env (`DATABASE_URL`, `SUPABASE_REF`) and frontend env (`VITE_API_URL`,
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
3. Re-run `flow_e2e.py` against real RS256 tokens (remove `AUTH_DISABLED=1`).
4. Implement invitation **acceptance** (unauthenticated token-claim endpoint + profile
   auto-provisioning) and wire the email provider.

**AI layer (roadmap):** incident triage from incident text · expedition delay/resupply forecasts ·
inventory-consumption anomaly detection · natural-language status briefs — all server-side behind
authenticated endpoints.

**Offline / sync (roadmap):** versioned local state + operation queue syncing to FastAPI/Supabase
with idempotent, conflict-aware mutations; audit remains server-authoritative.

---

## 14. Interactive documentation

A self-contained HTML build of this document lives at [`TRAXIS_DOCS.html`](./TRAXIS_DOCS.html):
embedded rendered diagrams, collapsible sections, sticky table of contents with scrollspy, copyable
commands and env tables, styled to the dark TRAXIS theme. No CDN or network required.

---

*Team ARCHITECTS — Smart India Hackathon 2026 · PS 26062 · MoES · NCPOR*
