import React, { useMemo, useState } from "react";
import { Plus, Siren } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, useToast } from "../components/ui";
import { DataTable, useStationLabels, useExpeditionLabels, usePersonnelLabels, userNameOf } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { StatusSwitcher, RowActions, withOrg } from "../components/module";
import { INCIDENT_STATUSES, INCIDENT_SEVERITIES, relTime } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowIncidents } from "../types";

type In = RowIncidents & { id: string };

export default function IncidentsPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;
  const [q, setQ] = useState("");
  const [sev, setSev] = useState("");
  const [sel, setSel] = useState<In | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, string | null>>({});

  const rows = useScopedRows("incidents", s) as In[];
  const canCreate = canAct(s, "incidents.create");
  const canUpd = canAct(s, "incidents.update");

  const station = useStationLabels(s.org.id);
  const exp = useExpeditionLabels(s.org.id);
  const personnel = usePersonnelLabels(s.org.id);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const text = `${r.incident_number} ${r.title} ${r.location ?? ""} ${r.category}`.toLowerCase();
        if (q && !text.includes(q.toLowerCase())) return false;
        if (sev && r.severity !== sev) return false;
        return true;
      }),
    [rows, q, sev],
  );

  const openNew = () => { setForm({ title: "", severity: "MEDIUM", category: "OTHER", status: "OPEN", location: "", station_id: "", expedition_id: "", assigned_to_personnel_id: "", description: "" }); setShowForm(true); };

  const save = () => {
    if (!form.title) return toast.push("error", "Title required.");
    const n = `INC-${new Date().getFullYear()}-${String(100 + rows.length).slice(1)}`;
    const row = withOrg(s.org.id, {
      incident_number: n, title: form.title, description: form.description || null, severity: form.severity,
      category: form.category, status: "OPEN", location: form.location || null, location_id: null,
      station_id: form.station_id || null, expedition_id: form.expedition_id || null,
      reported_by: s.user.id, assigned_to_personnel_id: form.assigned_to_personnel_id || null,
      reported_at: new Date().toISOString(), resolved_at: null,
    }) as In;
    demoStore.insert("incidents", row, s.org.id);
    demoStore.log(s.org.id, "INCIDENT_CREATED", "incident", row.id, { number: n, severity: row.severity }, s.user.id);
    toast.push("ok", `Incident ${n} reported.`);
    setShowForm(false);
  };

  const setStatus = (r: In, v: string) => {
    demoStore.update("incidents", r.id, { status: v, resolved_at: v === "RESOLVED" || v === "CLOSED" ? new Date().toISOString() : r.resolved_at ?? null });
    demoStore.log(s.org.id, "INCIDENT_UPDATED", "incident", r.id, { status: v }, s.user.id);
    toast.push("ok", `${r.incident_number} → ${v}`);
  };

  const openCount = rows.filter((r) => r.status !== "CLOSED" && r.status !== "RESOLVED").length;

  return (
    <div>
      <PageHeader title="Incidents" sub="Safety, medical, weather, equipment and logistics incidents — severity & lifecycle."
        actions={canCreate && <Btn variant="primary" onClick={openNew}><Plus size={15} /> Report incident</Btn>} />

      <div className="panel mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search number / title / category…" style={{ minWidth: 240 }} />
          <select className="select" style={{ width: "auto" }} value={sev} onChange={(e) => setSev(e.target.value)}>
            <option value="">All severities</option>
            {INCIDENT_SEVERITIES.map((x) => <option key={x}>{x}</option>)}
          </select>
          <span className="grow" />
          <span className="chip c-danger">{openCount} open</span>
        </div>
      </div>

      <DataTable
        rows={filtered}
        onRowClick={(r) => setSel(r)}
        emptyTitle="No incidents"
        columns={[
          { key: "num", label: "Number", nowrap: true, render: (r) => <b className="mono">{r.incident_number}</b> },
          { key: "title", label: "Incident", sort: (r) => r.title, render: (r) => <><div style={{ fontWeight: 600 }}>{r.title}</div><div className="small dim">{r.description}</div></> },
          { key: "cat", label: "Category", render: (r) => <Chip value={r.category} /> },
          { key: "severity", label: "Severity", render: (r) => <Chip value={r.severity} /> },
          { key: "where", label: "Where", render: (r) => <span className="small">{station.label(r.station_id) || r.location || exp.label(r.expedition_id) || "—"}</span> },
          { key: "by", label: "Reported", render: (r) => <span className="small dim">{userNameOf(r.reported_by)}<div className="dim">{relTime(r.reported_at)}</div></span> },
          { key: "status", label: "Status", render: (r) => canUpd ? <StatusSwitcher value={r.status} options={INCIDENT_STATUSES} onChange={(v) => setStatus(r, v)} /> : <Chip value={r.status} /> },
          { key: "_a", label: "", width: 40, render: (r) => <RowActions canEdit={canUpd} onView={() => setSel(r)} onEdit={() => setSel(r)} /> },
        ]}
      />

      {sel && (
        <Modal open onClose={() => setSel(null)} title={`${sel.incident_number} — ${sel.title}`} wide
          footer={<><Btn onClick={() => setSel(null)}>Close</Btn></>}>
          <div className="grid2 mb2">
            <div><div className="upp dim">Severity / status</div><div className="flex aic gap6 mt1"><Chip value={sel.severity} /><Chip value={sel.status} /></div></div>
            <div><div className="upp dim">Category</div><div className="mt1"><Chip value={sel.category} /></div></div>
            <div><div className="upp dim">Location</div><div className="mt1">{sel.location ?? station.label(sel.station_id) ?? "—"}</div></div>
            <div><div className="upp dim">Station / Expedition</div><div className="mt1">{station.label(sel.station_id)} · {exp.label(sel.expedition_id)}</div></div>
            <div><div className="upp dim">Reported by</div><div className="mt1">{userNameOf(sel.reported_by)} · {relTime(sel.reported_at)}</div></div>
            <div><div className="upp dim">Resolved</div><div className="mt1">{sel.resolved_at ? new Date(sel.resolved_at).toLocaleString() : "—"}</div></div>
          </div>
          {sel.description && <p className="small">{sel.description}</p>}
          <div className="banner banner-warn mt2"><Siren size={15} /> Escalate by raising severity to HIGH/CRITICAL — emergency response routing is handled in Field Operations.</div>
        </Modal>
      )}

      {showForm && (
        <Modal open onClose={() => setShowForm(false)} title="Report incident" wide
          footer={<><Btn onClick={() => setShowForm(false)}>Cancel</Btn><Btn variant="danger" onClick={save}><Siren size={15} /> Report incident</Btn></>}>
          <div className="grid2">
            <div style={{ gridColumn: "1 / -1" }}><Field label="Title" required><input className="input" value={form.title ?? ""} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field></div>
            <Field label="Severity"><select className="select" value={form.severity ?? ""} onChange={(e) => setForm({ ...form, severity: e.target.value })}>{INCIDENT_SEVERITIES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Category"><select className="select" value={form.category ?? ""} onChange={(e) => setForm({ ...form, category: e.target.value })}>{["MEDICAL", "WEATHER", "EQUIPMENT", "SAFETY", "SECURITY", "LOGISTICS", "ENVIRONMENT", "OTHER"].map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Location / site"><input className="input" value={form.location ?? ""} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
            <Field label="Station"><select className="select" value={form.station_id ?? ""} onChange={(e) => setForm({ ...form, station_id: e.target.value })}><option value="">— none —</option>{station.list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Expedition"><select className="select" value={form.expedition_id ?? ""} onChange={(e) => setForm({ ...form, expedition_id: e.target.value })}><option value="">— none —</option>{exp.list.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}</select></Field>
            <Field label="Assign to"><select className="select" value={form.assigned_to_personnel_id ?? ""} onChange={(e) => setForm({ ...form, assigned_to_personnel_id: e.target.value })}><option value="">— unassigned —</option>{personnel.list.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
            <div style={{ gridColumn: "1 / -1" }}><Field label="Description"><textarea className="input" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
