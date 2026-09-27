import React, { useMemo, useState } from "react";
import {
  Activity, Check, FileClock, Mail, Plus, Search, ShieldCheck, Settings as SettingsIcon,
  Trash2, UserCog, Users, X,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, Tabs, EmptyState, useToast, StatCard } from "../components/ui";
import { useOrgRows, useDemoVersion, demoStore } from "../lib/demo/store";
import { userNameOf } from "../components/table";
import { DataTable } from "../components/table";
import { useStationLabels, useExpeditionLabels } from "../components/table";
import { ROLES, ROLE_PERMISSIONS, PERMISSIONS } from "../lib/gen/catalog";
import { canAct, isOwner } from "../lib/rbac";
import { DEMO_USERS } from "../lib/demo/seed";
import { MEMBER_STATUSES, REQUEST_STATUSES, INVITATION_STATUSES, relTime, fmtDate, pretty } from "../lib/constants";
import type { Session } from "../types";
import { useConfirm } from "../components/ui";

type R = { id: string; [key: string]: unknown };
type MemberRow = R & {
  profile_id?: string | null;
  profile?: { id: string; fullName: string; email: string } | undefined;
  role?: string | null;
  primary_role_code?: string | null;
  station_scope?: string | null;
  expedition_scope?: string | null;
  status?: string | null;
  approved_at?: string | null;
};

export default function AdminPage() {
  const auth = useAuth();
  const s = auth.session;
  const [tab, setTab] = useState("overview");
  if (!s) return null;

  const available: { id: string; label: string }[] = [
    { id: "overview", label: "Overview" },
    ...(canAct(s, "users.read") ? [{ id: "users", label: "Users" }] : []),
    ...(canAct(s, "access_requests.read") || canAct(s, "users.read") ? [{ id: "requests", label: "Access Requests" }] : []),
    ...(canAct(s, "roles.read") ? [{ id: "roles", label: "Roles & Permissions" }] : []),
    ...(canAct(s, "invitations.read") ? [{ id: "invitations", label: "Invitations" }] : []),
    ...(canAct(s, "audit_logs.read") ? [{ id: "audit", label: "Audit Logs" }] : []),
    ...(canAct(s, "organizations.update") ? [{ id: "settings", label: "Settings" }] : []),
  ];
  if (!available.some((a) => a.id === tab)) setTab(available[0]?.id ?? "overview");
  const active = available.some((a) => a.id === tab) ? tab : available[0]?.id ?? "overview";

  return (
    <div>
      <PageHeader title="Administration" sub={`Organization governance — ${s.org.name}`} actions={<Chip value="MAIN_ADMIN" />} />
      <Tabs tabs={available} active={active} onChange={setTab} />
      <div className="mt2">
        {active === "overview" && <Overview />}
        {active === "users" && <UsersTab />}
        {active === "requests" && <RequestsTab />}
        {active === "roles" && <RolesTab />}
        {active === "invitations" && <InvitationsTab />}
        {active === "audit" && <AuditTab />}
        {active === "settings" && <SettingsTab />}
      </div>
    </div>
  );
}

/* ---------------- Overview ---------------- */
function Overview() {
  const auth = useAuth();
  const s = auth.session!;
  useDemoVersion();
  const members = useOrgRows("organization_memberships", s.org.id) as R[];
  const requests = useOrgRows("access_requests", s.org.id) as R[];
  const invitations = useOrgRows("invitations", s.org.id) as R[];
  const audit = useOrgRows("audit_logs", s.org.id) as R[];
  const owners = members.filter((m) => m.role === "owner");
  const admins = members.filter((m) => m.role === "admin");

  return (
    <div>
      <div className="stat-grid mb2">
        <StatCard label="Members" value={members.filter((m) => m.status === "ACTIVE").length} note={`${owners.length} owner · ${admins.length} admin`} icon={<Users size={17} />} tone="brand" />
        <StatCard label="Pending access requests" value={requests.filter((r) => r.status === "PENDING").length} note="awaiting decision" icon={<UserCog size={17} />} tone="warn" />
        <StatCard label="Active invitations" value={invitations.filter((i) => i.status === "PENDING").length} note="not yet accepted" icon={<Mail size={17} />} tone="info" />
        <StatCard label="Audit entries" value={audit.length} note="this session + seed" icon={<FileClock size={17} />} tone="neutral" />
      </div>

      <div className="panel mb2">
        <div className="panel-head"><ShieldCheck size={16} /> Administrators</div>
        <div className="panel-body">
          <table className="table">
            <thead><tr><th>Member</th><th>Kind</th><th>Primary role</th><th>Scope</th><th>Status</th></tr></thead>
            <tbody>
              {[...owners, ...admins].map((m) => (
                <tr key={m.id as string}>
                  <td style={{ fontWeight: 600 }}>{userNameOf(m.profile_id as string)}</td>
                  <td><Chip tone={m.role === "owner" ? "ok" : "info"}>{String(m.role)}</Chip></td>
                  <td><Chip value={m.primary_role_code as string} /></td>
                  <td className="small dim">{String(m.station_scope)} / {String(m.expedition_scope)}</td>
                  <td><Chip value={m.status as string} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="banner banner-info">
        <ShieldCheck size={15} /> The MAIN_ADMIN (role = owner) cannot be granted through join requests. Additional administrators get exactly the permissions the owner assigns (permission union, enforced server-side + RLS).
      </div>
    </div>
  );
}

/* ---------------- Users ---------------- */
function UsersTab() {
  const auth = useAuth();
  const s = auth.session!;
  const toast = useToast();
  const conf = useConfirm();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<R | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const members = useOrgRows("organization_memberships", s.org.id) as R[];
  const stations = useOrgRows("stations", s.org.id) as { id: string; name: string }[];
  const expeditions = useOrgRows("expeditions", s.org.id) as { id: string; expedition_code: string }[];
  const canDelete = isOwner(s);
  const me = s.user.id;

  const rows: MemberRow[] = members
    .map((m) => ({ ...m, profile: DEMO_USERS.find((u) => u.id === m.profile_id) }) as MemberRow)
    .filter((m) => (q ? (m.profile?.fullName ?? "").toLowerCase().includes(q.toLowerCase()) || (m.profile?.email ?? "").toLowerCase().includes(q.toLowerCase()) : true));

  const openEdit = (m: R) => {
    setEdit(m);
    setForm({
      membershipRole: String(m.role), status: String(m.status), primaryRole: String(m.primary_role_code ?? "VIEWER"),
      stationScope: String(m.station_scope), expeditionScope: String(m.expedition_scope),
      stationGrants: JSON.stringify(demoStore.list("member_station_grants").filter((g) => (g as R).membership_id === m.id).map((g) => (g as R).station_id)),
      expeditionGrants: JSON.stringify(demoStore.list("member_expedition_grants").filter((g) => (g as R).membership_id === m.id).map((g) => (g as R).expedition_id)),
    });
  };

  const save = () => {
    if (!edit) return;
    const res = auth.updateMembership(String(edit.id), {
      roleKind: form.membershipRole as Session["membership"]["roleKind"],
      status: form.status as Session["membership"]["status"],
      primaryRole: form.primaryRole,
      stationScope: form.stationScope,
      expeditionScope: form.expeditionScope,
    });
    if (!res.ok) return toast.push("error", res.error);
    // sync grants
    if (form.stationScope === "RESTRICTED") {
      const gs = demoStore.list("member_station_grants").filter((g) => (g as R).membership_id === edit.id);
      gs.forEach((g) => demoStore.remove("member_station_grants", (g as { id: string }).id));
      JSON.parse(form.stationGrants || "[]").forEach((sid: string) => demoStore.insert("member_station_grants", { membership_id: edit.id, station_id: sid }, s.org.id));
    }
    if (form.expeditionScope === "RESTRICTED") {
      const gs = demoStore.list("member_expedition_grants").filter((g) => (g as R).membership_id === edit.id);
      gs.forEach((g) => demoStore.remove("member_expedition_grants", (g as { id: string }).id));
      JSON.parse(form.expeditionGrants || "[]").forEach((eid: string) => demoStore.insert("member_expedition_grants", { membership_id: edit.id, expedition_id: eid }, s.org.id));
    }
    toast.push("ok", "Member access updated.");
    setEdit(null);
  };

  const toggle = (m: R, target: string) => {
    const res = auth.updateMembership(String(m.id), { status: target as Session["membership"]["status"] });
    if (!res.ok) toast.push("error", res.error); else toast.push("ok", `Member ${target.toLowerCase()}.`);
  };

  const hardDelete = (m: R) => {
    if (m.role === "owner") return toast.push("error", "The MAIN_ADMIN cannot be removed through this flow.");
    demoStore.remove("organization_memberships", String(m.id));
    demoStore.log(s.org.id, "USER_DELETED", "organization_membership", String(m.id), { target: userNameOf(m.profile_id as string) }, s.user.id);
    toast.push("info", "Membership removed (soft-deactivation is preferred for historical records).");
    setEdit(null);
  };

  return (
    <div>
      {conf.el}
      <div className="panel mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search member name / email…" style={{ minWidth: 260 }} />
          <span className="grow" />
          <span className="small dim">{rows.length} members</span>
        </div>
      </div>
      <DataTable
        rows={rows}
        onRowClick={(r) => openEdit(r)}
        emptyTitle="No members match"
        columns={[
          { key: "name", label: "Member", sort: (r) => r.profile?.fullName ?? "", render: (r) => <><div style={{ fontWeight: 600 }}>{r.profile?.fullName ?? userNameOf(r.profile_id as string)} {r.profile_id === me && <Chip value="YOU" tone="brand" />}</div><div className="small dim mono">{r.profile?.email ?? ""}</div></> },
          { key: "kind", label: "Role kind", render: (r) => <Chip tone={r.role === "owner" ? "ok" : r.role === "admin" ? "info" : "neutral"}>{String(r.role)}</Chip> },
          { key: "role", label: "Primary role", render: (r) => <Chip value={r.primary_role_code as string} /> },
          { key: "scope", label: "Station / Expedition", render: (r) => <span className="small dim">{String(r.station_scope)} / {String(r.expedition_scope)}</span> },
          { key: "status", label: "Status", render: (r) => <Chip value={r.status as string} /> },
          { key: "since", label: "Joined", render: (r) => <span className="small dim">{fmtDate(r.approved_at as string)}</span> },
        ]}
      />

      {edit && (
        <Modal open onClose={() => setEdit(null)} title={`Manage access — ${userNameOf(edit.profile_id as string)}`} wide
          footer={<><Btn onClick={() => setEdit(null)}>Cancel</Btn><Btn variant="primary" onClick={save}><Check size={15} /> Save changes</Btn></>}>
          <div className="grid2">
            <Field label="Membership kind"><select className="select" value={form.membershipRole} onChange={(e) => setForm({ ...form, membershipRole: e.target.value })} disabled={edit.role === "owner"}><option value="member">member</option><option value="admin">admin</option><option value="owner">owner</option></select></Field>
            <Field label="Primary role"><select className="select" value={form.primaryRole} onChange={(e) => setForm({ ...form, primaryRole: e.target.value })}>{ROLES.map((r) => <option key={r.code} value={r.code}>{r.code}</option>)}</select></Field>
            <Field label="Account status"><select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{MEMBER_STATUSES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Station scope"><select className="select" value={form.stationScope} onChange={(e) => setForm({ ...form, stationScope: e.target.value })}><option>ALL</option><option>NONE</option><option>RESTRICTED</option></select></Field>
            <Field label="Expedition scope"><select className="select" value={form.expeditionScope} onChange={(e) => setForm({ ...form, expeditionScope: e.target.value })}><option>ALL</option><option>NONE</option><option>RESTRICTED</option></select></Field>
            {edit.role !== "owner" && (
              <Field label="Quick status actions">
                <div className="flex wrap gap6">
                  <Btn size="sm" onClick={() => toggle(edit, "ACTIVE")}><Check size={13} /> Activate</Btn>
                  <Btn size="sm" variant="ghost" onClick={() => toggle(edit, "SUSPENDED")}>Suspend</Btn>
                  <Btn size="sm" variant="danger" onClick={() => toggle(edit, "DEACTIVATED")}>Deactivate</Btn>
                </div>
              </Field>
            )}
          </div>
          {form.stationScope === "RESTRICTED" && (
            <Field label="Station grants" hint="multi-select (ctrl/cmd)">
              <select multiple className="select" value={JSON.parse(form.stationGrants || "[]")}
                onChange={(e) => setForm({ ...form, stationGrants: JSON.stringify([...e.target.selectedOptions].map((o) => o.value)) })}>
                {stations.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
              </select>
            </Field>
          )}
          {form.expeditionScope === "RESTRICTED" && (
            <Field label="Expedition grants" hint="multi-select (ctrl/cmd)">
              <select multiple className="select" value={JSON.parse(form.expeditionGrants || "[]")}
                onChange={(e) => setForm({ ...form, expeditionGrants: JSON.stringify([...e.target.selectedOptions].map((o) => o.value)) })}>
                {expeditions.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}
              </select>
            </Field>
          )}
          <div className="small dim mt1">Effective permission set = union of role permissions + direct grants. Granting <b>MAIN_ADMIN</b> through this flow is not allowed for other members.</div>
          {canDelete && edit.role !== "owner" && (
            <Btn variant="danger" size="sm" className="mt2" onClick={() => conf.ask("Remove member permanently?", <>This removes <b>{userNameOf(edit.profile_id as string)}</b> from the organization. Prefer <b>Deactivate</b> to keep historical records. An audit entry is retained.</>, () => hardDelete(edit))}>
              <Trash2 size={14} /> Remove member…
            </Btn>
          )}
        </Modal>
      )}
    </div>
  );
}

/* ---------------- Access Requests ---------------- */
function RequestsTab() {
  const auth = useAuth();
  const s = auth.session!;
  const toast = useToast();
  const [sel, setSel] = useState<R | null>(null);
  const [deciding, setDeciding] = useState<"approve" | "reject" | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const requests = useOrgRows("access_requests", s.org.id) as R[];
  const stations = useOrgRows("stations", s.org.id) as { id: string; name: string }[];
  const expeditions = useOrgRows("expeditions", s.org.id) as { id: string; expedition_code: string }[];

  const pending = requests.filter((r) => r.status === "PENDING");
  const decided = requests.filter((r) => r.status !== "PENDING");

  const openApprove = (r: R) => {
    setSel(r);
    setDeciding("approve");
    setForm({ finalRole: String(r.suggested_role_code ?? "VIEWER"), membershipRole: "member", stationScope: "ALL", expeditionScope: "ALL", stationGrants: "[]", expeditionGrants: "[]", notes: "" });
  };
  const submitApprove = () => {
    if (!sel) return;
    const res = auth.approveRequest(String(sel.id), {
      finalRole: form.finalRole, membershipRole: (form.membershipRole as "admin" | "member") ?? "member",
      stationScope: form.stationScope as "ALL" | "NONE" | "RESTRICTED", expeditionScope: form.expeditionScope as "ALL" | "NONE" | "RESTRICTED",
      stationGrants: JSON.parse(form.stationGrants || "[]"), expeditionGrants: JSON.parse(form.expeditionGrants || "[]"), notes: form.notes || undefined,
    });
    if (!res.ok) return toast.push("error", res.error);
    toast.push("ok", res.message ?? "Approved.");
    setDeciding(null); setSel(null);
  };
  const submitReject = () => {
    if (!sel) return;
    const res = auth.rejectRequest(String(sel.id), form.notes || "Denied by administrator.");
    if (!res.ok) return toast.push("error", res.error);
    toast.push("ok", res.message ?? "Rejected.");
    setDeciding(null); setSel(null);
  };

  const canApprove = canAct(s, "access_requests.approve");

  return (
    <div>
      <div className="panel mb2">
        <div className="panel-head"><UserCog size={16} /> Pending ({pending.length})</div>
        <div className="panel-body">
          {pending.length === 0 ? <EmptyState title="No pending requests" body="Join requests submitted by applicants appear here for review." /> : (
            <table className="table">
              <thead><tr><th>Applicant</th><th>Requested role</th><th>Reason / responsibilities</th><th>Station</th><th>Expedition</th><th>Date</th><th /></tr></thead>
              <tbody>
                {pending.map((r) => (
                  <tr key={r.id as string}>
                    <td><div style={{ fontWeight: 600 }}>{r.full_name as string}</div><div className="small dim mono">{(r.email as string)}</div></td>
                    <td><Chip value={(r.suggested_role_label as string) || (r.suggested_role_code as string) || "—"} /></td>
                    <td className="small">{r.responsibilities as string}</td>
                    <td className="small">{stations.find((x) => x.id === r.suggested_station_id)?.name ?? "Any"}</td>
                    <td className="small mono">{expeditions.find((x) => x.id === r.suggested_expedition_id)?.expedition_code ?? "Any"}</td>
                    <td className="small dim">{relTime(r.created_at as string)}</td>
                    <td className="nowrap">
                      <div className="flex gap6">
                        <Btn size="sm" variant="accent" onClick={() => openApprove(r)}><Check size={13} /> Approve</Btn>
                        <Btn size="sm" variant="danger" onClick={() => { setSel(r); setDeciding("reject"); setForm({ notes: "" }); }}><X size={13} /> Reject</Btn>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head"><FileClock size={16} /> Decided ({decided.length}) — immutable audit record</div>
        <div className="panel-body">
          {decided.length === 0 ? <EmptyState title="Nothing decided yet" /> : (
            <table className="table">
              <thead><tr><th>Applicant</th><th>Status</th><th>Role</th><th>Decision note</th><th>By / at</th></tr></thead>
              <tbody>
                {decided.map((r) => (
                  <tr key={r.id as string}>
                    <td style={{ fontWeight: 600 }}>{r.full_name as string}</td>
                    <td><Chip value={r.status as string} /></td>
                    <td className="small">{String(r.suggested_role_label ?? r.suggested_role_code ?? "—")}</td>
                    <td className="small dim">{r.decision_notes as string ?? "—"}</td>
                    <td className="small dim">{userNameOf(r.decided_by as string)} · {fmtDate(r.decided_at as string)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {sel && deciding === "approve" && (
        <Modal open onClose={() => { setDeciding(null); setSel(null); }} title={`Approve ${sel.full_name as string}`} wide
          footer={<><Btn onClick={() => setDeciding(null)}>Cancel</Btn><Btn variant="accent" onClick={submitApprove}><Check size={15} /> Approve & grant access</Btn></>}>
          <div className="banner banner-info mb2" style={{ justifyContent: "flex-start" }}>
            <ShieldCheck size={15} /> You choose the final role, permissions and scopes — the applicant&apos;s suggestion is only a starting point.
          </div>
          <div className="grid2">
            <Field label="Final role"><select className="select" value={form.finalRole} onChange={(e) => setForm({ ...form, finalRole: e.target.value })}>{ROLES.filter((r) => r.code !== "MAIN_ADMIN" && r.code !== "CUSTOM").map((r) => <option key={r.code} value={r.code}>{r.code}</option>)}</select></Field>
            <Field label="Membership kind"><select className="select" value={form.membershipRole} onChange={(e) => setForm({ ...form, membershipRole: e.target.value })}><option value="member">member</option><option value="admin">admin</option></select></Field>
            <Field label="Station scope"><select className="select" value={form.stationScope} onChange={(e) => setForm({ ...form, stationScope: e.target.value })}><option>ALL</option><option>NONE</option><option>RESTRICTED</option></select></Field>
            <Field label="Expedition scope"><select className="select" value={form.expeditionScope} onChange={(e) => setForm({ ...form, expeditionScope: e.target.value })}><option>ALL</option><option>NONE</option><option>RESTRICTED</option></select></Field>
          </div>
          {form.stationScope === "RESTRICTED" && (
            <div className="mt2">
              <div className="small mb1" style={{ fontWeight: 600 }}>Granted stations</div>
              <div className="flex wrap gap6">
                {stations.map((st) => {
                  const arr = JSON.parse(form.stationGrants || "[]");
                  const on = arr.includes(st.id);
                  return <button key={st.id} className={`pill ${on ? "active" : ""}`} onClick={() => setForm({ ...form, stationGrants: JSON.stringify(on ? arr.filter((x: string) => x !== st.id) : [...arr, st.id]) })}>{st.name}</button>;
                })}
              </div>
            </div>
          )}
          {form.expeditionScope === "RESTRICTED" && (
            <div className="mt2">
              <div className="small mb1" style={{ fontWeight: 600 }}>Granted expeditions</div>
              <div className="flex wrap gap6">
                {expeditions.map((x) => {
                  const arr = JSON.parse(form.expeditionGrants || "[]");
                  const on = arr.includes(x.id);
                  return <button key={x.id} className={`pill ${on ? "active" : ""}`} onClick={() => setForm({ ...form, expeditionGrants: JSON.stringify(on ? arr.filter((y: string) => y !== x.id) : [...arr, x.id]) })}>{x.expedition_code}</button>;
                })}
              </div>
            </div>
          )}
          <Field label="Decision note" hint="recorded in audit">
            <textarea className="input" value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          {!canApprove && <div className="banner banner-warn mt2">You lack <code className="inline">access_requests.approve</code>.</div>}
        </Modal>
      )}

      {sel && deciding === "reject" && (
        <Modal open onClose={() => { setDeciding(null); setSel(null); }} title={`Reject ${sel.full_name as string}`}
          footer={<><Btn onClick={() => setDeciding(null)}>Cancel</Btn><Btn variant="danger" onClick={submitReject}><X size={15} /> Reject request</Btn></>}>
          <Field label="Reason (optional)" hint="retained in the audit record">
            <textarea className="input" value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- Roles & Permissions ---------------- */
function RolesTab() {
  const s = useAuth().session!;
  const [focus, setFocus] = useState<string | null>(null);
  const groups = useMemo(() => {
    const byRes = new Map<string, string[]>();
    for (const p of PERMISSIONS) {
      if (!byRes.has(p.resource)) byRes.set(p.resource, []);
      byRes.get(p.resource)!.push(`${p.action}`);
    }
    return [...byRes.entries()];
  }, []);

  return (
    <div>
      <div className="banner banner-info mb2" style={{ justifyContent: "flex-start" }}>
        <ShieldCheck size={15} /> Authorization is permission-based, never role-name based. Roles map to permission sets in <code className="inline">rbac.role_permissions</code>; MAIN_ADMIN holds the full catalog (owner wildcard).
      </div>
      <div className="grid3">
        {ROLES.map((r) => {
          const perms = ROLE_PERMISSIONS[r.code] ?? [];
          const n = perms.length;
          return (
            <div key={r.code} className="card card-pad" style={{ cursor: "pointer" }} onClick={() => setFocus(focus === r.code ? null : r.code)}>
              <div className="flex aic jcsb">
                <b className="mono">{r.code}</b>
                <Chip tone={r.code === "MAIN_ADMIN" ? "ok" : r.code === "CUSTOM" ? "neutral" : "info"}>{r.code === "MAIN_ADMIN" ? "all" : n}</Chip>
              </div>
              <div className="small dim mt1">{r.description}</div>
              {focus === r.code && (
                <div className="mt2 small">
                  <div className="flex wrap gap6">
                    {perms.map((p) => <Chip key={p} value={p} />)}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="panel mt2">
        <div className="panel-head"><Search size={14} /> Permission catalog by resource</div>
        <div className="panel-body">
          <table className="table">
            <thead><tr><th>Resource</th><th>Actions</th></tr></thead>
            <tbody>
              {groups.map(([res, acts]) => (
                <tr key={res}>
                  <td className="mono" style={{ fontWeight: 650 }}>{res}</td>
                  <td><div className="flex wrap gap6">{acts.map((a) => <Chip key={a} value={`${res}.${a}`} />)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Invitations ---------------- */
function InvitationsTab() {
  const auth = useAuth();
  const s = auth.session!;
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const inv = useOrgRows("invitations", s.org.id) as R[];

  const submit = () => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email ?? "")) return toast.push("error", "Enter a valid email.");
    const res = auth.invite({ email: form.email, role: form.role ?? "VIEWER", message: form.message, stationScope: form.stationScope ?? "ALL", expeditionScope: form.expeditionScope ?? "ALL" });
    if (!res.ok) return toast.push("error", res.error);
    toast.push("ok", res.message ?? "Invitation issued.");
    setShow(false);
  };

  return (
    <div>
      <div className="panel mb2">
        <div className="panel-head"><Mail size={16} /> Invitations ({inv.filter((i) => i.status === "PENDING").length} pending)</div>
        <div className="panel-body">
          <DataTable
            rows={inv}
            emptyTitle="No invitations"
            columns={[
              { key: "email", label: "Invited email", render: (r) => <b>{r.invited_email as string}</b> },
              { key: "role", label: "Role", render: (r) => <Chip value={(r.role_code as string) ?? "—"} /> },
              { key: "scope", label: "Scope", render: (r) => <span className="small dim">{String(r.station_scope)} / {String(r.expedition_scope)}</span> },
              { key: "msg", label: "Message", render: (r) => <span className="small dim">{r.message as string ?? "—"}</span> },
              { key: "exp", label: "Expires", nowrap: true, render: (r) => <span className="small dim">{fmtDate(r.expires_at as string)}</span> },
              { key: "by", label: "By", render: (r) => <span className="small">{userNameOf(r.invited_by as string)}</span> },
              { key: "status", label: "Status", render: (r) => <Chip value={r.status as string} /> },
              { key: "_a", label: "", width: 60, render: (r) => r.status === "PENDING" ? <Btn size="sm" variant="ghost" onClick={() => { auth.revokeInvitation(String(r.id)); toast.push("info", "Invitation revoked."); }}>Revoke</Btn> : null },
            ]}
          />
        </div>
      </div>
      {canAct(s, "invitations.create") && (
        <Btn variant="primary" onClick={() => { setForm({ email: "", role: "VIEWER", stationScope: "ALL", expeditionScope: "ALL", message: "" }); setShow(true); }}><Plus size={15} /> Invite user</Btn>
      )}
      <div className="banner banner-info mt2" style={{ justifyContent: "flex-start" }}>
        <Mail size={15} /> Delivery is designed to plug into an email provider later: only a SHA-256 hash of the one-time token is stored (see <code className="inline">security.issue_invitation</code> in 003).
      </div>

      {show && (
        <Modal open onClose={() => setShow(false)} title="Invite a user"
          footer={<><Btn onClick={() => setShow(false)}>Cancel</Btn><Btn variant="primary" onClick={submit}><Mail size={15} /> Issue invitation</Btn></>}>
          <div className="grid2">
            <Field label="Email" required><input className="input" type="email" value={form.email ?? ""} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Role"><select className="select" value={form.role ?? ""} onChange={(e) => setForm({ ...form, role: e.target.value })}>{ROLES.filter((r) => r.code !== "MAIN_ADMIN" && r.code !== "CUSTOM").map((r) => <option key={r.code} value={r.code}>{r.code}</option>)}</select></Field>
            <Field label="Station scope"><select className="select" value={form.stationScope ?? ""} onChange={(e) => setForm({ ...form, stationScope: e.target.value })}><option>ALL</option><option>NONE</option><option>RESTRICTED</option></select></Field>
            <Field label="Expedition scope"><select className="select" value={form.expeditionScope ?? ""} onChange={(e) => setForm({ ...form, expeditionScope: e.target.value })}><option>ALL</option><option>NONE</option><option>RESTRICTED</option></select></Field>
            <div style={{ gridColumn: "1 / -1" }}><Field label="Personal message"><textarea className="input" value={form.message ?? ""} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- Audit ---------------- */
function AuditTab() {
  const s = useAuth().session!;
  const [q, setQ] = useState("");
  const rows = useOrgRows("audit_logs", s.org.id) as R[];
  const filtered = rows
    .filter((r) => (q ? `${r.action} ${r.resource} ${r.resource_id ?? ""}`.toLowerCase().includes(q.toLowerCase()) : true))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  return (
    <div>
      <div className="panel mb2">
        <div className="panel-head">
          <FileClock size={16} /> Immutable audit trail ({rows.length})
          <span className="grow" />
          <SearchBox value={q} onChange={setQ} placeholder="Filter by action / resource…" />
        </div>
      </div>
      <DataTable
        rows={filtered}
        emptyTitle="No audit entries"
        emptyBody="Entries are appended when governance and operational actions occur in this demo session."
        columns={[
          { key: "when", label: "When", nowrap: true, render: (r) => <span className="small dim">{relTime(r.created_at as string)}</span> },
          { key: "action", label: "Action", nowrap: true, render: (r) => <Chip value={r.action as string} /> },
          { key: "actor", label: "Actor", render: (r) => <span className="small">{userNameOf(r.profile_id as string)}</span> },
          { key: "resource", label: "Resource", render: (r) => <span className="small"><code className="inline">{String(r.resource)}</code> <span className="dim">#{String(r.resource_id ?? "").slice(0, 18)}</span></span> },
          { key: "result", label: "Result", render: (r) => <Chip value={r.result as string} /> },
          { key: "meta", label: "Metadata", render: (r) => <span className="small dim">{r.metadata ? JSON.stringify(r.metadata) : ""}</span> },
        ]}
      />
      <div className="small dim mt1">
        In the real system <code className="inline">core.audit_logs</code> is INSERT-only (RLS denies UPDATE/DELETE) and written by <code className="inline">security.audit(...)</code>.
      </div>
    </div>
  );
}

/* ---------------- Settings ---------------- */
function SettingsTab() {
  const auth = useAuth();
  const s = auth.session!;
  const toast = useToast();
  const org = s.org;
  const [f, setF] = useState({ name: org.name, description: org.description ?? "", contact_email: org.contact_email ?? "", contact_phone: org.contact_phone ?? "", status: org.status ?? "ACTIVE" });
  const save = () => {
    demoStore.update("organizations", org.id, f);
    demoStore.log(org.id, "ORGANIZATION_UPDATED", "organization", org.id, { ...f }, s.user.id);
    toast.push("ok", "Organization settings updated.");
    auth.refresh();
  };
  return (
    <div style={{ maxWidth: 640 }}>
      <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="flex aic gap8" style={{ fontWeight: 700 }}><SettingsIcon size={16} /> Organization settings</div>
        <Field label="Organization name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Description"><textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Contact email"><input className="input" value={f.contact_email} onChange={(e) => setF({ ...f, contact_email: e.target.value })} /></Field>
          <Field label="Contact phone"><input className="input" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} /></Field>
        </div>
        <Field label="Status"><select className="select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option>ACTIVE</option><option>SUSPENDED</option><option>CLOSED</option></select></Field>
        <Btn variant="primary" onClick={save}><Check size={15} /> Save settings</Btn>
      </div>
      <div className="banner banner-info mt2">
        <Activity size={15} /> Tenant isolation: this organization&apos;s data can never be read by members of another organization — enforced by <code className="inline">organization_id</code> + RLS (database/rls.json).
      </div>
    </div>
  );
}
