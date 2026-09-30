import React, { useMemo, useState } from "react";
import { HardHat, Plus, Users } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, Tabs, EmptyState, useToast } from "../components/ui";
import { DataTable, useExpeditionLabels, userNameOf } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { RowActions, StatusSwitcher, withOrg } from "../components/module";
import { fmtDate } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowPersonnel, RowMemberDeployments } from "../types";

type Pe = RowPersonnel & { id: string };
type De = RowMemberDeployments & { id: string };

const PERSONNEL_STATUS = ["PENDING", "ACTIVE", "DEPLOYED", "IN_TRANSIT", "ON_LEAVE", "INACTIVE"];
const DEPLOY_STATUS = ["ALLOCATED", "CONFIRMED", "IN_TRANSIT", "DEPLOYED", "RETURNED", "REMOVED"];

export default function PersonnelPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;
  const [tab, setTab] = useState("personnel");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Pe | null>(null);
  const [showForm, setShowForm] = useState<null | "personnel" | "deployment">(null);
  const [form, setForm] = useState<Record<string, string | null>>({});

  const rows = useScopedRows("personnel", s) as Pe[];
  const deploys = useOrgRows("member_deployments", s.org.id) as De[];
  const canCreate = canAct(s, "personnel.create");
  const canUpd = canAct(s, "personnel.update");
  const canDel = canAct(s, "personnel.delete");

  const expRef = useExpeditionLabels(s.org.id);
  const personnelById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const text = `${r.full_name} ${r.personnel_code} ${r.designation ?? ""} ${r.department ?? ""}`.toLowerCase();
        return !q || text.includes(q.toLowerCase());
      }),
    [rows, q],
  );

  const openPersonnelForm = () => { setForm({ personnel_code: "", full_name: "", designation: "", department: "", email: "", phone: "", status: "PENDING", emergency_contact_name: "", emergency_contact_phone: "", emergency_contact_relation: "" }); setShowForm("personnel"); };
  const openDeployForm = () => { setForm({ personnel_id: "", expedition_id: "", role_on_expedition: "", status: "ALLOCATED" }); setShowForm("deployment"); };

  const savePersonnel = () => {
    if (!form.personnel_code || !form.full_name) return toast.push("error", "Code and full name are required.");
    const row = withOrg(s.org.id, { ...form, user_id: null, qualifications: null, blood_group: null, email: form.email || null, phone: form.phone || null, emergency_contact_name: form.emergency_contact_name || null, emergency_contact_phone: form.emergency_contact_phone || null, emergency_contact_relation: form.emergency_contact_relation || null }) as Pe;
    demoStore.insert("personnel", row, s.org.id);
    demoStore.log(s.org.id, "PERSONNEL_CREATED", "personnel", row.id, { code: row.personnel_code }, s.user.id);
    toast.push("ok", "Personnel record created.");
    setShowForm(null);
  };
  const saveDeployment = () => {
    if (!form.personnel_id || !form.expedition_id) return toast.push("error", "Select a person and an expedition.");
    demoStore.insert("member_deployments", { ...form, organization_id: s.org.id }, s.org.id);
    demoStore.log(s.org.id, "DEPLOYMENT_CREATED", "member_deployment", null, form, s.user.id);
    toast.push("ok", "Deployment added.");
    setShowForm(null);
  };

  return (
    <div>
      <PageHeader title="Personnel" sub="Directory, qualifications and expedition deployments."
        actions={canCreate && <Btn variant="primary" onClick={openPersonnelForm}><Plus size={15} /> Add personnel</Btn>} />

      <Tabs tabs={[{ id: "personnel", label: `Directory (${rows.length})` }, { id: "deployments", label: `Deployments (${deploys.length})` }]} active={tab} onChange={setTab} />

      <div className="panel mt2 mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search name / code / designation…" style={{ minWidth: 250 }} />
          {tab === "deployments" && <Btn variant="secondary" size="sm" onClick={openDeployForm}><Users size={14} /> Assign member</Btn>}
        </div>
      </div>

      {tab === "personnel" ? (
        <DataTable
          rows={filtered}
          onRowClick={(r) => setSel(r)}
          emptyTitle="No personnel records"
          columns={[
            { key: "code", label: "Code", nowrap: true, sort: (r) => r.personnel_code, render: (r) => <b className="mono">{r.personnel_code}</b> },
            { key: "name", label: "Name", sort: (r) => r.full_name, render: (r) => <div style={{ fontWeight: 600 }}>{r.full_name}</div> },
            { key: "role", label: "Designation", render: (r) => <span className="small">{r.designation ?? "—"}</span> },
            { key: "dept", label: "Department", render: (r) => <span className="small dim">{r.department ?? "—"}</span> },
            { key: "contact", label: "Contact", render: (r) => <span className="small dim">{r.email ?? r.phone ?? "—"}</span> },
            { key: "status", label: "Status", render: (r) => canUpd ? <StatusSwitcher value={r.status} options={PERSONNEL_STATUS} onChange={(v) => { demoStore.update("personnel", r.id, { status: v }); demoStore.log(s.org.id, "PERSONNEL_UPDATED", "personnel", r.id, { status: v }, s.user.id); toast.push("ok", `${r.full_name} → ${v}`); }} /> : <Chip value={r.status} /> },
            { key: "_a", label: "", width: 40, render: (r) => <RowActions canEdit={canUpd} canDelete={canDel} onView={() => setSel(r)} onEdit={() => setSel(r)} onDelete={() => { demoStore.remove("personnel", r.id); demoStore.log(s.org.id, "PERSONNEL_DELETED", "personnel", r.id, null, s.user.id); toast.push("info", "Record removed (real system prefers soft-deactivation to preserve history)."); }} /> },
          ]}
        />
      ) : (
        <DataTable
          rows={deploys}
          emptyTitle="No deployments"
          columns={[
            { key: "personnel", label: "Personnel", render: (r) => <span style={{ fontWeight: 600 }}>{personnelById.get(r.personnel_id)?.full_name ?? "—"}</span> },
            { key: "expedition", label: "Expedition", render: (r) => <span className="mono">{expRef.label(r.expedition_id)}</span> },
            { key: "role", label: "Role", render: (r) => <span className="small">{r.role_on_expedition ?? "—"}</span> },
            { key: "dates", label: "Dates", render: (r) => <span className="small dim">{r.departure_date ?? "…"} → {r.arrival_date ?? "…"}</span> },
            { key: "status", label: "Status", render: (r) => <StatusSwitcher value={r.status} options={DEPLOY_STATUS} onChange={(v) => { demoStore.update("member_deployments", r.id, { status: v }); demoStore.log(s.org.id, "DEPLOYMENT_UPDATED", "member_deployment", r.id, { status: v }, s.user.id); }} /> },
          ]}
        />
      )}

      {sel && (
        <Modal open onClose={() => setSel(null)} title={`${sel.full_name}`} wide footer={<Btn onClick={() => setSel(null)}>Close</Btn>}>
          <div className="grid2">
            <div><div className="upp dim">Code / status</div><div className="flex aic gap6 mt1"><b className="mono">{sel.personnel_code}</b><Chip value={sel.status} /></div></div>
            <div><div className="upp dim">Designation</div><div className="mt1">{sel.designation ?? "—"}</div></div>
            <div><div className="upp dim">Department</div><div className="mt1">{sel.department ?? "—"}</div></div>
            <div><div className="upp dim">Deployments</div><div className="mt1">{deploys.filter((d) => d.personnel_id === sel.id).map((d) => <Chip key={d.id} value={expRef.label(d.expedition_id)} />)}</div></div>
          </div>
          <hr className="soft" />
          <dl className="kv">
            <dt>Email</dt><dd>{sel.email ?? "—"}</dd>
            <dt>Phone</dt><dd>{sel.phone ?? "—"}</dd>
            <dt>Emergency contact</dt><dd>{sel.emergency_contact_name ? `${sel.emergency_contact_name} (${sel.emergency_contact_relation ?? ""}) ${sel.emergency_contact_phone ?? ""}` : "—"}</dd>
            <dt>Qualifications</dt><dd>{sel.qualifications ? JSON.stringify(sel.qualifications) : "—"}</dd>
            <dt>Added</dt><dd>{fmtDate(sel.created_at)}</dd>
          </dl>
          <div className="banner banner-warn mt2" style={{ alignItems: "flex-start" }}><HardHat size={15} style={{ marginTop: 2 }} /> Sensitive fields (emergency contact, blood group, qualifications) should only be exposed to users with personnel.read — never to third parties.</div>
        </Modal>
      )}

      {showForm === "personnel" && (
        <Modal open onClose={() => setShowForm(null)} title="Add personnel" wide
          footer={<><Btn onClick={() => setShowForm(null)}>Cancel</Btn><Btn variant="primary" onClick={savePersonnel}><HardHat size={15} /> Save personnel</Btn></>}>
          <div className="grid2">
            <Field label="Personnel code" required hint="org-internal"><input className="input" value={form.personnel_code ?? ""} onChange={(e) => setForm({ ...form, personnel_code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Full name" required><input className="input" value={form.full_name ?? ""} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
            <Field label="Designation"><input className="input" value={form.designation ?? ""} onChange={(e) => setForm({ ...form, designation: e.target.value })} /></Field>
            <Field label="Department"><input className="input" value={form.department ?? ""} onChange={(e) => setForm({ ...form, department: e.target.value })} /></Field>
            <Field label="Email"><input className="input" value={form.email ?? ""} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" value={form.phone ?? ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="Status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{PERSONNEL_STATUS.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Emergency contact name"><input className="input" value={form.emergency_contact_name ?? ""} onChange={(e) => setForm({ ...form, emergency_contact_name: e.target.value })} /></Field>
            <Field label="Emergency phone"><input className="input" value={form.emergency_contact_phone ?? ""} onChange={(e) => setForm({ ...form, emergency_contact_phone: e.target.value })} /></Field>
            <Field label="Emergency relation"><input className="input" value={form.emergency_contact_relation ?? ""} onChange={(e) => setForm({ ...form, emergency_contact_relation: e.target.value })} /></Field>
          </div>
        </Modal>
      )}

      {showForm === "deployment" && (
        <Modal open onClose={() => setShowForm(null)} title="Assign member to expedition"
          footer={<><Btn onClick={() => setShowForm(null)}>Cancel</Btn><Btn variant="primary" onClick={saveDeployment}><Users size={15} /> Assign</Btn></>}>
          <div className="grid2">
            <Field label="Personnel" required><select className="select" value={form.personnel_id ?? ""} onChange={(e) => setForm({ ...form, personnel_id: e.target.value })}><option value="">Choose…</option>{rows.filter((p) => p.status !== "INACTIVE").map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.personnel_code})</option>)}</select></Field>
            <Field label="Expedition" required><select className="select" value={form.expedition_id ?? ""} onChange={(e) => setForm({ ...form, expedition_id: e.target.value })}><option value="">Choose…</option>{expRef.list.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}</select></Field>
            <Field label="Role on expedition"><input className="input" value={form.role_on_expedition ?? ""} onChange={(e) => setForm({ ...form, role_on_expedition: e.target.value })} placeholder="e.g. Glaciologist" /></Field>
            <Field label="Status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{DEPLOY_STATUS.map((x) => <option key={x}>{x}</option>)}</select></Field>
          </div>
          <div className="small dim mt1">Linked to <code className="inline">member_deployments</code> — used for expedition personnel assignment &amp; reporting. Created by: {userNameOf(s.user.id)}</div>
        </Modal>
      )}
    </div>
  );
}
