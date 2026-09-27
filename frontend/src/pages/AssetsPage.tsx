import React, { useMemo, useState } from "react";
import { Fuel, Plus, Wrench } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, EmptyState, useToast, Tabs } from "../components/ui";
import { DataTable, useStationLabels, useExpeditionLabels, usePersonnelLabels } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { StatusSwitcher, RowActions, withOrg } from "../components/module";
import { fmtDate } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowAssets, RowAssetAssignments } from "../types";

type As = RowAssets & { id: string };
type AA = RowAssetAssignments & { id: string };

const ASSET_STATUS = ["AVAILABLE", "ASSIGNED", "IN_TRANSIT", "IN_STORAGE", "IN_MAINTENANCE", "DISPOSED", "RETIRED"];
const CONDITION = ["NEW", "SERVICEABLE", "WORN", "REPAIRABLE", "UNREPAIRABLE"];
const CATS = ["VEHICLE", "VESSEL", "AIRCRAFT", "GENERATOR", "SCIENTIFIC", "MEDICAL", "COMMUNICATION", "COMPUTER", "FURNITURE", "EQUIPMENT", "OTHER"];

export default function AssetsPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;
  const [q, setQ] = useState("");
  const [statusF, setStatusF] = useState("");
  const [sel, setSel] = useState<As | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [assignTo, setAssignTo] = useState<As | null>(null);
  const [form, setForm] = useState<Record<string, string | null>>({});

  const rows = useScopedRows("assets", s) as As[];
  const ledger = useOrgRows("asset_assignments", s.org.id) as AA[];
  const canCreate = canAct(s, "assets.create");
  const canUpd = canAct(s, "assets.update");

  const station = useStationLabels(s.org.id);
  const exp = useExpeditionLabels(s.org.id);
  const personnel = usePersonnelLabels(s.org.id);

  const assignmentsOf = (aid: string) => ledger.filter((l) => l.asset_id === aid);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const text = `${r.asset_code} ${r.name} ${r.serial_number ?? ""} ${r.category}`.toLowerCase();
        if (q && !text.includes(q.toLowerCase())) return false;
        if (statusF && r.status !== statusF) return false;
        return true;
      }),
    [rows, q, statusF],
  );

  const due = rows.filter((r) => r.next_maintenance_date && new Date(r.next_maintenance_date).getTime() < Date.now() + 30 * 86400e3 && !["DISPOSED", "RETIRED"].includes(r.status as string));

  const setStatus = (r: As, v: string) => {
    demoStore.update("assets", r.id, { status: v });
    demoStore.log(s.org.id, "ASSET_UPDATED", "asset", r.id, { status: v }, s.user.id);
    toast.push("ok", `${r.asset_code} → ${v}`);
  };
  const saveAsset = () => {
    if (!form.asset_code || !form.name) return toast.push("error", "Asset code and name required.");
    const row = withOrg(s.org.id, {
      ...form,
      purchase_date: form.purchase_date || null,
      purchase_cost: form.purchase_cost ? Number(form.purchase_cost) : null,
      warranty_until: form.warranty_until || null,
      last_maintenance_date: form.last_maintenance_date || null,
      next_maintenance_date: form.next_maintenance_date || null,
      serial_number: form.serial_number || null, vendor: form.vendor || null, maintenance_notes: form.maintenance_notes || null,
      assigned_personnel_id: null, assigned_station_id: null, assigned_expedition_id: null,
    }) as As;
    demoStore.insert("assets", row, s.org.id);
    demoStore.log(s.org.id, "ASSET_CREATED", "asset", row.id, { code: row.asset_code }, s.user.id);
    toast.push("ok", "Asset registered.");
    setShowForm(false);
  };
  const assign = () => {
    if (!assignTo) return;
    const payload: Record<string, unknown> = { asset_id: assignTo.id, assigned_at: new Date().toISOString(), returned_at: null, notes: null };
    if (form.assignee) {
      payload.assigned_to_personnel_id = form.assignee;
      demoStore.update("assets", assignTo.id, { status: "ASSIGNED", assigned_personnel_id: form.assignee, assigned_expedition_id: form.expedition_id || null, assigned_station_id: form.station_id || null });
    } else if (form.station_id) {
      payload.assigned_station_id = form.station_id;
      demoStore.update("assets", assignTo.id, { status: "ASSIGNED", assigned_station_id: form.station_id, assigned_expedition_id: form.expedition_id || null });
    }
    demoStore.insert("asset_assignments", payload, s.org.id);
    demoStore.log(s.org.id, "ASSET_ASSIGNED", "asset", assignTo.id, { ...payload }, s.user.id);
    toast.push("ok", "Assignment recorded.");
    setAssignTo(null);
  };

  return (
    <div>
      <PageHeader title="Assets" sub="Asset registry, condition, maintenance windows and assignment ledger."
        actions={canCreate && <Btn variant="primary" onClick={() => { setForm({ asset_code: "", name: "", category: "EQUIPMENT", condition: "NEW", status: "IN_STORAGE" }); setShowForm(true); }}><Plus size={15} /> Register asset</Btn>} />

      <div className="panel mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search code / name / serial…" style={{ minWidth: 250 }} />
          <select className="select" style={{ width: "auto" }} value={statusF} onChange={(e) => setStatusF(e.target.value)}>
            <option value="">All statuses</option>
            {ASSET_STATUS.map((x) => <option key={x}>{x}</option>)}
          </select>
          <span className="grow" />
          {due.length > 0 && <span className="chip c-warn"><Wrench size={12} /> {due.length} maintenance due</span>}
        </div>
      </div>

      <DataTable
        rows={filtered}
        onRowClick={(r) => setSel(r)}
        emptyTitle="No assets"
        columns={[
          { key: "code", label: "Asset code", nowrap: true, sort: (r) => r.asset_code, render: (r) => <b className="mono">{r.asset_code}</b> },
          { key: "name", label: "Asset", sort: (r) => r.name, render: (r) => <><div style={{ fontWeight: 600 }}>{r.name}</div>{r.serial_number && <div className="small dim mono">{r.serial_number}</div>}</> },
          { key: "category", label: "Category", render: (r) => <Chip value={r.category} /> },
          { key: "condition", label: "Condition", render: (r) => <Chip value={r.condition} /> },
          { key: "location", label: "Location", render: (r) => <span className="small dim">{station.label(r.assigned_station_id) || exp.label(r.assigned_expedition_id) || personnel.label(r.assigned_personnel_id) || "—"}</span> },
          { key: "maint", label: "Next maint.", nowrap: true, render: (r) => r.next_maintenance_date ? <span className={new Date(r.next_maintenance_date).getTime() < Date.now() + 30 * 86400e3 ? "chip c-warn" : "small dim"}>{fmtDate(r.next_maintenance_date)}</span> : <span className="small dim">—</span> },
          { key: "status", label: "Status", render: (r) => canUpd ? <StatusSwitcher value={r.status} options={ASSET_STATUS} onChange={(v) => setStatus(r, v)} /> : <Chip value={r.status} /> },
          { key: "_a", label: "", width: 40, render: (r) => <RowActions canEdit={canUpd} onView={() => setSel(r)} onEdit={() => setSel(r)} /> },
        ]}
      />

      {sel && (
        <Modal open onClose={() => setSel(null)} title={`${sel.asset_code} — ${sel.name}`} wide
          footer={<>
            {canUpd && <Btn variant="primary" size="sm" onClick={() => { setAssignTo(sel); setForm({ assignee: sel.assigned_personnel_id ?? "", station_id: sel.assigned_station_id ?? "", expedition_id: sel.assigned_expedition_id ?? "" }); }}><Fuel size={14} /> Assign / relocate</Btn>}
            <Btn onClick={() => setSel(null)}>Close</Btn>
          </>}>
          <div className="grid2 mb2">
            <div><div className="upp dim">Category / status</div><div className="flex aic gap6 mt1"><Chip value={sel.category} /><Chip value={sel.condition} /><Chip value={sel.status} /></div></div>
            <div><div className="upp dim">Purchase</div><div className="small mt1">{fmtDate(sel.purchase_date)} · ₹{sel.purchase_cost?.toLocaleString() ?? "—"} · {sel.vendor ?? "—"}</div></div>
            <div><div className="upp dim">Warranty until</div><div className="small mt1">{fmtDate(sel.warranty_until)}</div></div>
            <div><div className="upp dim">Maintenance</div><div className="small mt1">last {fmtDate(sel.last_maintenance_date)} · next {fmtDate(sel.next_maintenance_date)}</div></div>
          </div>
          {sel.description && <p className="small mb2">{sel.description}</p>}
          <div className="upp dim mb1">Assignment ledger</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {assignmentsOf(sel.id).length === 0 && <EmptyState title="No assignments yet" body="Assign to personnel, station or expedition to begin lifecycle tracking." />}
            {assignmentsOf(sel.id).map((a) => (
              <div key={a.id} className="flex aic gap8" style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "6px 10px" }}>
                <div className="grow small">
                  {a.assigned_to_personnel_id ? personnel.label(a.assigned_to_personnel_id) : a.assigned_station_id ? station.label(a.assigned_station_id) : exp.label(a.assigned_expedition_id)}
                </div>
                <span className="small dim">{fmtDate(a.assigned_at)}</span>
                {a.returned_at && <Chip value="RETURNED" />}
                {!a.returned_at && canUpd && <Btn size="sm" variant="ghost" onClick={() => { demoStore.update("asset_assignments", a.id, { returned_at: new Date().toISOString() }); demoStore.update("assets", sel.id, { status: "AVAILABLE", assigned_personnel_id: null }); demoStore.log(s.org.id, "ASSET_RETURNED", "asset", sel.id, {}, s.user.id); toast.push("ok", "Asset returned"); }}>Return</Btn>}
              </div>
            ))}
          </div>
        </Modal>
      )}

      {assignTo && (
        <Modal open onClose={() => setAssignTo(null)} title={`Assign ${assignTo.asset_code}`}
          footer={<><Btn onClick={() => setAssignTo(null)}>Cancel</Btn><Btn variant="primary" onClick={assign}>Record assignment</Btn></>}>
          <div className="grid2">
            <Field label="Assign to personnel"><select className="select" value={form.assignee ?? ""} onChange={(e) => setForm({ ...form, assignee: e.target.value })}><option value="">— not personnel —</option>{personnel.list.filter((p) => p.status !== "INACTIVE").map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
            <Field label="Station"><select className="select" value={form.station_id ?? ""} onChange={(e) => setForm({ ...form, station_id: e.target.value })}><option value="">— none —</option>{station.list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Expedition"><select className="select" value={form.expedition_id ?? ""} onChange={(e) => setForm({ ...form, expedition_id: e.target.value })}><option value="">— none —</option>{exp.list.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}</select></Field>
          </div>
        </Modal>
      )}

      {showForm && (
        <Modal open onClose={() => setShowForm(false)} title="Register asset" wide
          footer={<><Btn onClick={() => setShowForm(false)}>Cancel</Btn><Btn variant="primary" onClick={saveAsset}><Fuel size={15} /> Save asset</Btn></>}>
          <div className="grid2">
            <Field label="Asset code" required hint="e.g. VEH-BH-02"><input className="input" value={form.asset_code ?? ""} onChange={(e) => setForm({ ...form, asset_code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Name" required><input className="input" value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Category"><select className="select" value={form.category ?? ""} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Serial number"><input className="input" value={form.serial_number ?? ""} onChange={(e) => setForm({ ...form, serial_number: e.target.value })} /></Field>
            <Field label="Condition"><select className="select" value={form.condition ?? ""} onChange={(e) => setForm({ ...form, condition: e.target.value })}>{CONDITION.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{ASSET_STATUS.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Purchase date"><input className="input" type="date" value={form.purchase_date ?? ""} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} /></Field>
            <Field label="Purchase cost (₹)"><input className="input" type="number" value={form.purchase_cost ?? ""} onChange={(e) => setForm({ ...form, purchase_cost: e.target.value })} /></Field>
            <Field label="Vendor"><input className="input" value={form.vendor ?? ""} onChange={(e) => setForm({ ...form, vendor: e.target.value })} /></Field>
            <Field label="Warranty until"><input className="input" type="date" value={form.warranty_until ?? ""} onChange={(e) => setForm({ ...form, warranty_until: e.target.value })} /></Field>
            <Field label="Next maintenance"><input className="input" type="date" value={form.next_maintenance_date ?? ""} onChange={(e) => setForm({ ...form, next_maintenance_date: e.target.value })} /></Field>
            <Field label="Last maintenance"><input className="input" type="date" value={form.last_maintenance_date ?? ""} onChange={(e) => setForm({ ...form, last_maintenance_date: e.target.value })} /></Field>
            <div style={{ gridColumn: "1 / -1" }}><Field label="Maintenance notes"><textarea className="input" value={form.maintenance_notes ?? ""} onChange={(e) => setForm({ ...form, maintenance_notes: e.target.value })} /></Field></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
