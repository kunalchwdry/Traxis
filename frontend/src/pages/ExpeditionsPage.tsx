import React, { useMemo, useState } from "react";
import { Plus, Rocket, Satellite } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, EmptyState, useToast, LoadingState } from "../components/ui";
import { DataTable, useStationLabels } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { StatusSwitcher, RowActions, withOrg } from "../components/module";
import { EXPEDITION_STATUSES, OPERATIONAL_FLOW, PHASE_STATUSES, fmtDate, pretty } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowExpeditions, RowExpeditionPhases } from "../types";

type R = RowExpeditions & { id: string };
type Ph = RowExpeditionPhases & { id: string };

const BLANK: Record<string, string | null> = {
  expedition_code: "", name: "", description: "", expedition_type: "ANTARCTIC", status: "DRAFT",
  start_date: "", end_date: "", origin: "", destination: "",
};

export default function ExpeditionsPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;

  const rows = useScopedRows("expeditions", s) as R[];
  const phases = useOrgRows("expedition_phases", s.org.id) as Ph[];
  const [q, setQ] = useState("");
  const [statusF, setStatusF] = useState("");
  const [sel, setSel] = useState<R | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<Record<string, string | null>>(BLANK);
  const [busy, setBusy] = useState(false);

  const canUpdate = canAct(s, "expeditions.update");
  const canCreate = canAct(s, "expeditions.create");
  const canDelete = canAct(s, "expeditions.delete");

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const text = `${r.expedition_code} ${r.name} ${r.destination ?? ""}`.toLowerCase();
        if (q && !text.includes(q.toLowerCase())) return false;
        if (statusF && r.status !== statusF) return false;
        return true;
      }),
    [rows, q, statusF],
  );

  const phaseMap = useMemo(() => {
    const m = new Map<string, Ph[]>();
    for (const p of phases) {
      const arr = m.get(p.expedition_id) ?? [];
      arr.push(p);
      m.set(p.expedition_id, arr);
    }
    return m;
  }, [phases]);

  const setStatus = (r: R, next: string) => {
    demoStore.update("expeditions", r.id, { status: next });
    demoStore.log(s.org.id, "EXPEDITION_UPDATED", "expedition", r.id, { field: "status", to: next }, s.user.id);
    toast.push("ok", `${r.expedition_code} → ${next}`);
  };

  const openNew = () => { setForm(BLANK); setCreating(true); };
  const submitNew = () => {
    if (!form.expedition_code || !form.name) { toast.push("error", "Code and name are required."); return; }
    setBusy(true);
    const row = withOrg(s.org.id, { ...form, start_date: form.start_date || null, end_date: form.end_date || null }) as R;
    demoStore.insert("expeditions", row, s.org.id);
    // seed lifecycle phases for the new expedition
    OPERATIONAL_FLOW.forEach((ph, i) => {
      demoStore.insert("expedition_phases", {
        expedition_id: row.id, phase: ph, status: i === 0 && row.status !== "DRAFT" ? "IN_PROGRESS" : "PENDING",
        planned_start: null, planned_end: null, actual_start: null, actual_end: null, notes: null,
      }, s.org.id);
    });
    demoStore.log(s.org.id, "EXPEDITION_CREATED", "expedition", row.id, { code: row.expedition_code }, s.user.id);
    setBusy(false); setCreating(false);
    toast.push("ok", "Expedition created with full lifecycle phases.");
  };

  const deleteRow = (r: R) => {
    demoStore.remove("expeditions", r.id);
    demoStore.log(s.org.id, "EXPEDITION_DELETED", "expedition", r.id, null, s.user.id);
    setSel(null);
    toast.push("info", `${r.expedition_code} removed (demo store).`);
  };

  return (
    <div>
      <PageHeader
        title="Expeditions"
        sub="Programmes and their operational lifecycle — from planning to reporting."
        actions={canCreate && <Btn variant="primary" onClick={openNew}><Plus size={15} /> New expedition</Btn>}
      />

      <div className="panel mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search code / name / destination…" style={{ minWidth: 260 }} />
          <select className="select" style={{ width: "auto" }} value={statusF} onChange={(e) => setStatusF(e.target.value)} aria-label="Filter status">
            <option value="">All statuses</option>
            {EXPEDITION_STATUSES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <span className="grow" />
          <span className="small dim">{filtered.length} shown</span>
        </div>
      </div>

      <DataTable
        rows={filtered}
        onRowClick={(r) => setSel(r)}
        emptyTitle="No expeditions match"
        emptyBody="Adjust filters or create a new expedition."
        columns={[
          { key: "code", label: "Code", nowrap: true, sort: (r) => r.expedition_code, render: (r) => <b className="mono">{r.expedition_code}</b> },
          { key: "name", label: "Expedition", sort: (r) => r.name, render: (r) => <><div style={{ fontWeight: 600 }}>{r.name}</div><div className="small dim">{r.description}</div></> },
          { key: "type", label: "Type", render: (r) => <Chip value={r.expedition_type} /> },
          { key: "dates", label: "Dates", nowrap: true, render: (r) => <span className="small">{fmtDate(r.start_date)} → {fmtDate(r.end_date)}</span> },
          { key: "route", label: "Route", render: (r) => <span className="small dim">{r.origin ?? "—"} → {r.destination ?? "—"}</span> },
          { key: "phases", label: "Phases", render: (r) => { const list = phaseMap.get(r.id) ?? []; const done = list.filter((p) => p.status === "COMPLETED").length; return (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div className="progress" style={{ width: 70 }}><span style={{ width: `${list.length ? Math.round((done / list.length) * 100) : 0}%` }} /></div>
              <span className="small dim">{done}/{list.length}</span>
            </div> ); } },
          { key: "status", label: "Status", render: (r) => canUpdate
            ? <StatusSwitcher value={r.status} options={EXPEDITION_STATUSES} onChange={(v) => setStatus(r, v)} />
            : <Chip value={r.status} /> },
          { key: "_a", label: "", width: 40, render: (r) => (
            <RowActions canEdit={canUpdate} canDelete={canDelete} onView={() => setSel(r)} onEdit={() => setSel(r)} onDelete={() => deleteRow(r)} />
          ) },
        ]}
      />

      {/* detail modal */}
      {sel && (
        <Modal open onClose={() => setSel(null)} title={`${sel.expedition_code} — ${sel.name}`} wide
          footer={
            <>
              {canDelete && <Btn variant="danger" onClick={() => deleteRow(sel)}>Delete</Btn>}
              <Btn onClick={() => setSel(null)}>Close</Btn>
            </>
          }
        >
          <div className="grid2 mb2">
            <div><div className="upp dim">Type / status</div><div className="flex aic gap6 mt1"><Chip value={sel.expedition_type} /><Chip value={sel.status} /></div></div>
            <div><div className="upp dim">Window</div><div className="small">{fmtDate(sel.start_date)} → {fmtDate(sel.end_date)}</div></div>
            <div><div className="upp dim">Route</div><div>{sel.origin ?? "—"} → {sel.destination ?? "—"}</div></div>
            <div><div className="upp dim">Updated</div><div className="small dim">{sel.updated_at ? new Date(sel.updated_at).toLocaleString() : "—"}</div></div>
          </div>
          {sel.description && <p className="small mb2">{sel.description}</p>}
          <div className="upp dim mb1">Operational lifecycle</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {(phaseMap.get(sel.id) ?? []).map((p) => (
              <div key={p.id} className="flex aic gap8" style={{ padding: "6px 8px", border: "1px solid var(--line)", borderRadius: 8 }}>
                <div className="grow" style={{ fontWeight: 600, fontSize: 13 }}>{pretty(p.phase)}</div>
                {canUpdate
                  ? <StatusSwitcher value={p.status} options={PHASE_STATUSES} onChange={(v) => { demoStore.update("expedition_phases", p.id, { status: v }); demoStore.log(s.org.id, "PHASE_UPDATED", "expedition_phase", p.id, { phase: p.phase, to: v }, s.user.id); toast.push("ok", `${pretty(p.phase)} → ${v}`); }} />
                  : <Chip value={p.status} />}
              </div>
            ))}
          </div>
          <div className="banner banner-info mt2" style={{ alignItems: "flex-start" }}>
            <Satellite size={15} style={{ marginTop: 2 }} /> Phases mirror the TRAXIS lifecycle: planning → allocation → personnel → cargo → transport → receiving → inventory → assets → field ops → monitoring → emergency → return → reporting.
          </div>
        </Modal>
      )}

      {creating && (
        <Modal open onClose={() => setCreating(false)} title="New expedition" wide
          footer={<><Btn onClick={() => setCreating(false)}>Cancel</Btn><Btn variant="primary" disabled={busy} onClick={submitNew}><Rocket size={15} /> Create expedition</Btn></>}
        >
          {busy ? <LoadingState label="Registering…" /> : (
            <div className="grid2">
              <Field label="Expedition code" required hint="e.g. 43ISEA"><input className="input" value={form.expedition_code ?? ""} onChange={(e) => setForm({ ...form, expedition_code: e.target.value.toUpperCase() })} /></Field>
              <Field label="Name" required><input className="input" value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Type"><select className="select" value={form.expedition_type ?? ""} onChange={(e) => setForm({ ...form, expedition_type: e.target.value })}><option>ANTARCTIC</option><option>ARCTIC</option><option>OCEAN</option><option>TRAINING</option><option>OTHER</option></select></Field>
              <Field label="Initial status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{EXPEDITION_STATUSES.map((x) => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Start date"><input className="input" type="date" value={form.start_date ?? ""} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></Field>
              <Field label="End date"><input className="input" type="date" value={form.end_date ?? ""} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></Field>
              <Field label="Origin" hint="port / city"><input className="input" value={form.origin ?? ""} onChange={(e) => setForm({ ...form, origin: e.target.value })} /></Field>
              <Field label="Destination"><input className="input" value={form.destination ?? ""} onChange={(e) => setForm({ ...form, destination: e.target.value })} /></Field>
              <Field label="Description" hint="full width">
                <textarea className="input" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
