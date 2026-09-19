# TRAXIS — Organization Admin Email + Access-Request + Invitation Flow: End-to-End Audit & Fix Report

**Scope:** full-chain fix (schema → API → frontend messaging), *not* a cosmetic patch.
**Date:** 2026-09-06 · Status: backend implemented & tested live · frontend demo converged · fresh-install schema synced

---

## 1. Executive summary

The org join flow had no single authority for "does this email administer an organization?". Three
independent, slightly conflicting implementations existed (two in the frontend demo, one only in the
back-end design), the DB access-request table could not record *who* the resolved admin was or *whether*
the applicant was notified, and a genuine route-ordering bug meant the resolver endpoint was swallowed by
a generic row endpoint and returned a misleading `500`/`403` instead of the real answer.

The fix makes the backend/database the only authority, records admin + notification state on the rows so
no request is ever silently lost, and gives applicants and administrators precise, differentiated
messages for every outcome (unknown account, non-admin account, one org, many orgs, already a member,
duplicate pending, decision stored even when no mailer is configured).

Verified end-to-end: **19/19 HTTP flow tests pass** against the live Supabase-backed API; every domain
endpoint answers `200`; frontend typecheck and production build pass.

## 2. Symptoms → root causes (traced, not assumed)

| # | Symptom you could observe | Root cause found |
|---|---|---|
| R1 | Typing an admin email either "worked" or showed a single vague error; no reason given when the account existed but was not an admin. | The join probe (`AuthPage` inline `findOrg`) and the provider (`auth.tsx` `orgForAdminEmail`) were **two different copies** of admin logic, and neither distinguished "no such account" (404) from "account exists but is not an administrator" (403) from "administers N orgs" (400). |
| R2 | `GET /api/v1/organizations/resolve-admin` returned confusing errors (observed `500` `UndefinedColumn`, later `403 no_active_membership`) — exactly when it was supposed to answer the join-form probe. | **Route shadowing:** the generic `resources` router was registered *before* the flows router, so the literal path `/organizations/resolve-admin` matched `GET /organizations/{row_id}` and ran the wrong handler. |
| R3 | A request could be "submitted" in the UI yet an admin had no record of whom to notify or whether a notification had been sent. | `core.access_requests` had no resolved-admin column and no notification columns; `core.invitations` had none either. |
| R4 | Duplicate/conflicting admin-lookup semantics (role vs. role-grant vs. org status) could disagree between layers. | No canonical resolver existed; the backend hand-off referenced the intent but the codebase had scattered partial checks. |
| R5 | (Demo) Re-signing in as an applicant who already submitted a request did **not** return them to a pending/denied screen. | Demo session builder keyed "pending" off `organization_memberships.status=PENDING`, but pending state really lives on `access_requests` rows (as in the real DB). |
| R6 | Notification was either assumed sent or silently skipped depending on provider config. | No provider-agnostic mailer with explicit `NOT_CONFIGURED` semantics; risk of "sent" claims that never happened. |

## 3. Database changes (schema)

- **`database/migrations/005_access_notifications.sql`** (applied to the live DB, additive, idempotent `IF NOT EXISTS`, never alters existing data):
  - `core.access_requests` += `admin_profile_id uuid → core.profiles (ON DELETE SET NULL)`, `notification_status text NOT NULL DEFAULT 'PENDING'`, `notification_error text`, `notification_sent_at timestamptz`.
  - `core.invitations` += `notification_status text NOT NULL DEFAULT 'PENDING'`, `notification_error text`, `notification_sent_at timestamptz`.
  - Indexes `idx_access_requests_org_status_created`, `idx_invitations_org_status`.
- **`database/schema.json`** now carries the same columns/FK so **fresh installs** bake them into generated `003_organization_access.sql`; `005` is retained and re-runs harmlessly as an upgrade path for any pre-005 install. Regeneration (`database/tools/generate.py --check`) passes with zero drift; `frontend/src/lib/gen/db.ts` gained only optional fields.

## 4. Backend API changes (`/home/user/backend/app`)

- **`resolve.py` (new, canonical):** `orgs_administered_by_email`, `public_admin_orgs`, `profile_id_by_email`, `normalize_email`. Single SQL authority: an email administers an **ACTIVE** org when it holds an **ACTIVE** membership whose holder is `owner`/`admin` **or** whose primary role carries `access_requests.approve`. Ordinary members are never admins.
- **`email.py` (new):** provider-agnostic, env-credentialed, non-blocking. Unconfigured ⇒ `NOT_CONFIGURED` — **never** a silent send, never blocks or deletes the business row.
- **`routers/flows.py` (rewritten):**
  - `POST /organizations` — transaction-safe org creation; creator becomes the single `owner` / `MAIN_ADMIN`.
  - `GET /organizations/resolve-admin?email=` — profile-only probe; 404 / 403 / 200 with the org list.
  - `POST /access-requests` — profile-only submission; guards: unknown admin `404`, non-admin `403`, needs org pick `400`, already-member `409`, duplicate pending `409`; persists and *then* best-effort notifies (status recorded on the row).
  - `POST /access-requests/{id}/approve | reject` — permission-gated (`access_requests.approve/reject`), self-approval blocked; creates ACTIVE membership + optional station/expedition grants; decision immutable + audited.
  - `PATCH /memberships/{id}`, `POST /invitations`, `POST /invitations/{id}/revoke`, `PATCH /organizations/{org_id}` — with the matching seeded permissions.
- **`auth.py` real-bug fix:** `bearer_claims` was declared `async` while every call site awaited nothing → JWT verification never ran. Now sync `def`.
- **`main.py` route-order fix (R2):** `flows` router is included **before** `resources` so literal flow paths win over generic `/organizations/{row_id}`.

## 5. Frontend changes (`/home/user/frontend`)

- **`src/lib/adminResolver.ts` (new):** one canonical demo resolver mirroring `backend/app/resolve.py` (ACTIVE org + owner/admin-or-approve-grant) and one message source `JOIN_MESSAGES`. Replaces both former duplicates.
- **`src/lib/auth.tsx`:** `submitJoinRequest` now probes via the resolver and returns distinct errors (unknown account / not-an-admin / pick-an-org / already-member / duplicate-pending) mirroring the backend 404/403/400/409s; duplicate & already-member checks are **org-scoped**; re-sign-in surfaces the applicant's latest request (pending **or** denied) from `access_requests` rows (R5). Approve/reject/invite confirmations state explicitly that the email notice is sent once SMTP is configured.
- **`src/pages/AuthPage.tsx`:** join form's duplicated inline lookup removed; on blur it probes with live feedback; admins of multiple orgs get an **org picker**; error copy is precise per state.

## 6. Test evidence

`backend/tests/flow_e2e.py` against the live API (`AUTH_DISABLED=1` synthetic-token dev mode; real Supabase session-pooler DB; throwaway profiles/orgs created through the real `auth.users → core.profiles` trigger and deleted afterwards):

```
PASS  A org-create status · 201               PASS  J non-admin email -> 403 not-authorized · 403
PASS  A creator is MAIN_ADMIN owner           PASS  B multi-org admin resolves both · 2
PASS  I unknown admin -> 404 no-admin         PASS  C multi-org requires selection · 400
PASS  B admin email resolves · 200            PASS  C org-picker join created · 200
PASS  C join request created · 200            PASS  G role permissions effective (no users.update) · 31 perms
PASS  C notification not sent but persisted · NOT_CONFIGURED
PASS  C duplicate pending -> 409              PASS  H reject ok · 200
PASS  D admin sees pending request · 200      PASS  H request stored as rejected even with no mailer
PASS  E approve ok · 200                      PASS  cleanup done
PASS  E membership active with role           -----------------
                                              19/19 passed
```

Companion verification: `python3 -m compileall app tests` OK; `import app.main` OK; OpenAPI exposes **52 paths** including all flows + generic tables; `generate.py --check` OK.

## 7. Security / correctness properties (enforced in the API)

- No auto-approval anywhere: submit ⇒ PENDING only; membership appears only via an admin decision.
- Org is always derived from the session; client-supplied orgs are ignored (except the join-probe org pick, which is validated against the resolver).
- Permission gates: `access_requests.approve/reject`, `invitations.create/revoke`, `users.update`, `organizations.update`; `MAIN_ADMIN` cannot be granted through a join request; creator is the single owner.
- Writes are best-effort audited into `core.audit_logs`; decisions immutable and recorded even when email delivery is `NOT_CONFIGURED`.
- No secrets in DB; notification columns store only outcome/error, never tokens. `token_hash` only (SHA-256) is stored for invitations.
- `email.py` is fail-open for the *record* (business state commits) but never fabricates a "sent" outcome.

## 8. Live health matrix (2026-09-06)

`/health`, `/api/v1/me`, `/api/v1/stations`, `/expeditions`, `/personnel`, `/cargo_items`, `/assets`, `/inventory_items`, `/incidents`, `/tasks`, `/organization_memberships`, `/access_requests` → all `200`. Frontend: `npm run typecheck` clean, `npm run build` clean.

## 9. Remaining environment variables & go-live steps

Not yet set (required for production, **do not** use `AUTH_DISABLED=1`):

| Var | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | backend | Session-pooler DSN (`postgres.…@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres`, URL-encoded) |
| `SUPABASE_URL` / `JWKS_URL`, `JWT_AUDIENCE` | backend | RS256 Supabase token verification |
| `SMTP_*` (host/port/user/pass/from) | backend | Real admin/applicant/invite email (until set, `notification_status='NOT_CONFIGURED'`) |
| `CORS_ORIGINS` | backend | Frontend origin(s) |
| `VITE_API_URL` | frontend | Switches demo store → live FastAPI (`src/lib/api/config.ts`, typed client ready) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | frontend | Supabase Auth sign-in so the browser holds real JWTs |

Ops notes: keep **rotating the Supabase postgres password** (the earlier one was exposed mid-session and must be treated as compromised). Apply order for any fresh project: `001 → 002 → 003 → 004 → 005` (005 is idempotent). Restart the API after changing env.

## 10. Known limits & follow-ups

- **Invitation acceptance is not yet implemented** anywhere: an unauthenticated accept endpoint (consume `token_hash`/token, auto-provision the profile) plus a UI accept page is the next vertical slice. Until then invitations are issuable/revocable and listed with status, but no membership is created on "accept".
- `scope.py` treats any non-`RESTRICTED` scope (incl. `NONE`) as unrestricted; `NONE` semantics should be pinned by a dedicated test before it is relied upon.
- Live-mode frontend auth depends on the Supabase anon key (above); demo mode remains the default until `VITE_API_URL` is set.
- E2E is run in `AUTH_DISABLED=1` dev mode; re-run the suite against real JWKS verification once `SUPABASE_URL`/audience are configured.

**Files changed/added (this audit):** `database/schema.json`, `database/migrations/003_organization_access.sql` (regenerated), `…/005_access_notifications.sql` (existing, kept), `backend/app/{email,resolve,main}.py`, `backend/app/routers/flows.py`, `backend/app/auth.py`, `backend/tests/flow_e2e.py`, `frontend/src/lib/adminResolver.ts`, `frontend/src/lib/auth.tsx`, `frontend/src/pages/AuthPage.tsx`, `frontend/src/lib/gen/db.ts` (regenerated).
