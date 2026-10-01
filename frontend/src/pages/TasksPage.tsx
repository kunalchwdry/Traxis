import React, { useMemo, useState } from "react";
import { CheckCircle2, ClipboardList, Plus } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, EmptyState, useToast } from "../components/ui";
import { DataTable, useStationLabels, useExpeditionLabels, usePersonnelLabels, userNameOf } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { StatusSwitcher, withOrg } from "../components/module";
import { TASK_PRIORITIES, TASK_STATUSES, fmtDate } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowTasks } from "../types";

type Tk = RowTasks & { id: string };

export default function TasksPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;
  const [q, setQ] = useState("");
  const [statusF, setStatusF] = useState("");
  const [mineOnly, setMineOnly] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, string | null>>({});

  const rows = useScopedRows("tasks", s) as Tk[];
  const canCreate = canAct(s, "tasks.create");
  const canAssign = canAct(s, "tasks.assign");
  const canUpd = canAct(s, "tasks.update");

  const station = useStationLabels(s.org.id);
  const exp = useExpeditionLabels(s.org.id);
  const members = useOrgRows("organization_memberships", s.org.id).map((m) => (m as { profile_id: string }).profile_id);
  const assignees = usePersonnelLabels(s.org.id);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of rows) { const st = t.status ?? "UNSPECIFIED"; c[st] = (c[st] ?? 0) + 1; }
    return c;
  }, [rows]);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const text = `${r.title} ${r.description ?? ""}`.toLowerCase();
        if (q && !text.includes(q.toLowerCase())) return false;
        if (statusF && r.status !== statusF) return false;
        if (mineOnly && r.assigned_to !== s.user.id) return false;
        return true;
      }),
    [rows, q, statusF, mineOnly, s.user.id],
  );

  const openNew = () => { setForm({ title: "", description: "", priority: "MEDIUM", status: "TODO", task_type: "GENERAL", assigned_to: "", personnel_id: "", expedition_id: "", station_id: "", due_date: "" }); setShowForm(true); };

  const save = () => {
    if (!form.title) return toast.push("error", "Title required.");
    const row = withOrg(s.org.id, {
      title: form.title, description: form.description || null, priority: form.priority, status: form.status ?? "TODO",
      task_type: form.task_type ?? "GENERAL", assigned_to: form.assigned_to || null, assigned_by: s.user.id,
      personnel_id: form.personnel_id || null, station_id: form.station_id || null, expedition_id: form.expedition_id || null,
      due_date: form.due_date || null, completed_at: null,
    }) as Tk;
    demoStore.insert("tasks", row, s.org.id);
    demoStore.log(s.org.id, "TASK_CREATED", "task", row.id, { title: row.title }, s.user.id);
    if (row.assigned_to) demoStore.log(s.org.id, "TASK_ASSIGNED", "task", row.id, { to: row.assigned_to }, s.user.id);
    toast.push("ok", "Task created.");
    setShowForm(false);
  };

  const setStatus = (r: Tk, v: string) => {
    demoStore.update("tasks", r.id, { status: v, completed_at: v === "COMPLETED" ? new Date().toISOString() : r.completed_at ?? null });
    demoStore.log(s.org.id, v === "COMPLETED" ? "TASK_UPDATED" : "TASK_UPDATED", "task", r.id, { status: v }, s.user.id);
    toast.push("ok", `Task → ${v}`);
  };

  return (
    <div>
      <PageHeader title="Tasks" sub="Duty rosters, logistics actions, maintenance jobs and admin to-dos."
        actions={canCreate && <Btn variant="primary" onClick={() => { openNew(); }}><Plus size={15} /> New task</Btn>} />

      <div className="flex wrap gap12 mb2">
        {TASK_STATUSES.map((st) => (
          <div key={st} className="card card-pad" style={{ padding: "8px 14px", display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }} onClick={() => setStatusF(statusF === st ? "" : st)}>
            <Chip value={st} /><b className="mono">{counts[st] ?? 0}</b>
          </div>
        ))}
        <button className={`pill ${mineOnly ? "active" : ""}`} onClick={() => setMineOnly(!mineOnly)}>Assigned to me</button>
      </div>

      <div className="panel mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search tasks…" style={{ minWidth: 240 }} />
          {statusF && <Btn variant="ghost" size="sm" onClick={() => setStatusF("")}>Clear status filter</Btn>}
        </div>
      </div>

      <DataTable
        rows={filtered}
        emptyTitle="No tasks"
        columns={[
          { key: "title", label: "Task", sort: (r) => r.title, render: (r) => <><div style={{ fontWeight: 600 }}>{r.title}</div>{r.description && <div className="small dim">{r.description}</div>}</> },
          { key: "prio", label: "Priority", render: (r) => <Chip value={r.priority} /> },
          { key: "type", label: "Type", render: (r) => <Chip value={r.task_type} /> },
          { key: "assignee", label: "Assignee", render: (r) => <span className="small">{userNameOf(r.assigned_to)}{r.assigned_by ? <span className="dim"> · by {userNameOf(r.assigned_by)}</span> : null}</span> },
          { key: "ctx", label: "Context", render: (r) => <span className="small dim">{station.label(r.station_id) || exp.label(r.expedition_id) || "—"}</span> },
          { key: "due", label: "Due", nowrap: true, render: (r) => r.due_date ? <span className={r.status === "TODO" && new Date(r.due_date).getTime() < Date.now() ? "chip c-danger" : "small"}>{fmtDate(r.due_date)}</span> : <span className="small dim">—</span> },
          { key: "status", label: "Status", render: (r) => canUpd || r.assigned_to === s.user.id ? <StatusSwitcher value={r.status} options={TASK_STATUSES} onChange={(v) => setStatus(r, v)} /> : <Chip value={r.status} /> },
          { key: "_c", label: "", width: 40, render: (r) => r.status !== "COMPLETED" && (canUpd || r.assigned_to === s.user.id) ? (
            <button className="btn btn-sm btn-ghost" title="Mark complete" onClick={() => setStatus(r, "COMPLETED")}><CheckCircle2 size={15} color="var(--ok)" /></button>
          ) : null },
        ]}
      />

      {showForm && (
        <Modal open onClose={() => setShowForm(false)} title="New task" wide
          footer={<><Btn onClick={() => setShowForm(false)}>Cancel</Btn><Btn variant="primary" onClick={save}><ClipboardList size={15} /> Create task</Btn></>}>
          <div className="grid2">
            <div style={{ gridColumn: "1 / -1" }}><Field label="Title" required><input className="input" value={form.title ?? ""} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field></div>
            <Field label="Priority"><select className="select" value={form.priority ?? ""} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{TASK_PRIORITIES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Type"><select className="select" value={form.task_type ?? ""} onChange={(e) => setForm({ ...form, task_type: e.target.value })}>{["GENERAL", "LOGISTICS", "MAINTENANCE", "SAFETY", "ADMIN", "FIELD", "REPORTING"].map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{TASK_STATUSES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Due date"><input className="input" type="date" value={form.due_date ?? ""} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
            <Field label="Assign to (member)" hint={canAssign ? "you may assign" : "requires tasks.assign"}>
              <select className="select" value={form.assigned_to ?? ""} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })} disabled={!canAssign}>
                <option value="">— unassigned —</option>
                {members.map((pid) => <option key={pid} value={pid}>{userNameOf(pid)}</option>)}
              </select>
            </Field>
            <Field label="Personnel link"><select className="select" value={form.personnel_id ?? ""} onChange={(e) => setForm({ ...form, personnel_id: e.target.value })}><option value="">— none —</option>{assignees.list.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
            <Field label="Expedition"><select className="select" value={form.expedition_id ?? ""} onChange={(e) => setForm({ ...form, expedition_id: e.target.value })}><option value="">— none —</option>{exp.list.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}</select></Field>
            <Field label="Station"><select className="select" value={form.station_id ?? ""} onChange={(e) => setForm({ ...form, station_id: e.target.value })}><option value="">— none —</option>{station.list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <div style={{ gridColumn: "1 / -1" }}><Field label="Description"><textarea className="input" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
