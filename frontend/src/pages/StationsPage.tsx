import React, { useMemo, useState } from "react";
import { MapPin, Plus, Snowflake } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, Tabs, EmptyState, useToast, LoadingState } from "../components/ui";
import { DataTable, useExpeditionLabels } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { StatusSwitcher, RowActions, withOrg } from "../components/module";
import { fmtDate } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowStations, RowLocations } from "../types";

type St = RowStations & { id: string };
type Lo = RowLocations & { id: string };

const STATION_TYPES = ["BASE_STATION", "SUMMER_STATION", "WINTER_STATION", "SUB_STATION", "RESEARCH_CAMP", "LOGISTICS_HUB", "OTHER"];
const STATION_STATUS = ["PLANNED", "ACTIVE", "MAINTENANCE", "INACTIVE", "CLOSED"];
const LOC_TYPES = ["WAYPOINT", "STATION", "RESEARCH_SITE", "SUPPLY_DEPOT", "VESSEL", "AIRFIELD", "PORT", "CAMP", "OTHER"];

export default function StationsPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;
  const [tab, setTab] = useState("stations");
  const [q, setQ] = useState("");
  const [statusF, setStatusF] = useState("");
  const [sel, setSel] = useState<St | null>(null);
  const [showForm, setShowForm] = useState<null | "station" | "location">(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Record<string, string | null>>({});

  const rows = useScopedRows("stations", s) as St[];
  const locs = useScopedRows("locations", s) as Lo[];
  const canCreate = canAct(s, "stations.create");
  const canUpd = canAct(s, "stations.update");
  const canDel = canAct(s, "stations.delete");
  const canLocEdit = canAct(s, "locations.create") || canAct(s, "locations.update");

  const expRef = useExpeditionLabels(s.org.id);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const text = `${r.name} ${r.code} ${r.country}`.toLowerCase();
        if (q && !text.includes(q.toLowerCase())) return false;
        if (statusF && r.status !== statusF) return false;
        return true;
      }),
    [rows, q, statusF],
  );

  const stationsSel = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const stationLabel = (id?: string | null) => (id && stationsSel.get(id) ? `${stationsSel.get(id)!.name} (${stationsSel.get(id)!.code})` : "—");

  const openStationForm = () => { setForm({ name: "", code: "", country: "ANTARCTICA", station_type: "SUMMER_STATION", status: "ACTIVE", latitude: "", longitude: "", description: "" }); setShowForm("station"); };
  const openLocForm = () => { setForm({ name: "", location_type: "WAYPOINT", latitude: "", longitude: "", description: "", station_id: "", expedition_id: "" }); setShowForm("location"); };

  const saveStation = () => {
    if (!form.name || !form.code) return toast.push("error", "Name and code are required.");
    const lat = form.latitude ? Number(form.latitude) : null;
    const lng = form.longitude ? Number(form.longitude) : null;
    const row = withOrg(s.org.id, { ...form, latitude: lat, longitude: lng, contact_information: null }) as St;
    demoStore.insert("stations", row, s.org.id);
    demoStore.log(s.org.id, "STATION_CREATED", "station", row.id, { code: row.code }, s.user.id);
    toast.push("ok", `Station ${row.code} added.`);
    setShowForm(null);
  };
  const saveLoc = () => {
    if (!form.name) return toast.push("error", "Location name required.");
    const row = withOrg(s.org.id, {
      ...form, latitude: form.latitude ? Number(form.latitude) : null, longitude: form.longitude ? Number(form.longitude) : null,
      station_id: form.station_id || null, expedition_id: form.expedition_id || null,
    }) as Lo;
    demoStore.insert("locations", row, s.org.id);
    demoStore.log(s.org.id, "STATION_CREATED", "location", row.id, {}, s.user.id);
    toast.push("ok", "Location added.");
    setShowForm(null);
  };

  return (
    <div>
      <PageHeader
        title="Stations & locations"
        sub="Polar stations, research camps and operational hubs."
        actions={canCreate && <Btn variant="primary" onClick={openStationForm}><Plus size={15} /> New station</Btn>}
      />

      <Tabs tabs={[{ id: "stations", label: `Stations (${rows.length})` }, { id: "locations", label: `Locations (${locs.length})` }]} active={tab} onChange={setTab} />

      <div className="panel mt2 mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder={tab === "stations" ? "Search station / code…" : "Search location…"} style={{ minWidth: 240 }} />
          {tab === "stations" && (
            <select className="select" style={{ width: "auto" }} value={statusF} onChange={(e) => setStatusF(e.target.value)}>
              <option value="">All statuses</option>
              {STATION_STATUS.map((x) => <option key={x}>{x}</option>)}
            </select>
          )}
          {tab === "locations" && <Btn variant="secondary" size="sm" onClick={openLocForm}><Plus size={14} /> New location</Btn>}
        </div>
      </div>

      {tab === "stations" ? (
        <DataTable
          rows={filtered}
          onRowClick={(r) => setSel(r)}
          emptyTitle="No stations"
          columns={[
            { key: "code", label: "Code", nowrap: true, sort: (r) => r.code, render: (r) => <b className="mono">{r.code}</b> },
            { key: "name", label: "Station", sort: (r) => r.name, render: (r) => <><div style={{ fontWeight: 600 }}>{r.name}</div><div className="small dim">{r.description}</div></> },
            { key: "country", label: "Country", render: (r) => <span className="small">{r.country}</span> },
            { key: "type", label: "Type", render: (r) => <Chip value={r.station_type} /> },
            { key: "coord", label: "Coordinates", nowrap: true, render: (r) => <span className="mono small">{r.latitude != null ? `${Number(r.latitude).toFixed(3)}, ${Number(r.longitude).toFixed(3)}` : "—"}</span> },
            { key: "since", label: "Updated", render: (r) => <span className="small dim">{r.updated_at ? fmtDate(r.updated_at) : "—"}</span> },
            { key: "status", label: "Status", render: (r) => canUpd ? <StatusSwitcher value={r.status} options={STATION_STATUS} onChange={(v) => { demoStore.update("stations", r.id, { status: v }); demoStore.log(s.org.id, "STATION_UPDATED", "station", r.id, { status: v }, s.user.id); toast.push("ok", `${r.code} → ${v}`); }} /> : <Chip value={r.status} /> },
            { key: "_a", label: "", width: 40, render: (r) => <RowActions canEdit={canUpd} canDelete={canDel} onView={() => setSel(r)} onEdit={() => setSel(r)} onDelete={() => { demoStore.remove("stations", r.id); demoStore.log(s.org.id, "STATION_DELETED", "station", r.id, null, s.user.id); toast.push("info", `${r.code} removed.`); }} /> },
          ]}
        />
      ) : (
        <DataTable
          rows={locs}
          emptyTitle="No locations yet"
          emptyBody="Add waypoints, research sites and depots used by your operations."
          columns={[
            { key: "name", label: "Location", sort: (r) => r.name, render: (r) => <span style={{ fontWeight: 600 }}>{r.name}</span> },
            { key: "type", label: "Type", render: (r) => <Chip value={r.location_type} /> },
            { key: "coord", label: "Coordinates", nowrap: true, render: (r) => <span className="mono small">{r.latitude != null ? `${Number(r.latitude).toFixed(3)}, ${Number(r.longitude).toFixed(3)}` : "—"}</span> },
            { key: "station", label: "Station", render: (r) => <span className="small">{stationLabel(r.station_id)}</span> },
            { key: "expedition", label: "Expedition", render: (r) => <span className="mono small">{expRef.label(r.expedition_id)}</span> },
            { key: "desc", label: "Description", render: (r) => <span className="small dim">{r.description ?? "—"}</span> },
          ]}
        />
      )}

      {sel && (
        <Modal open onClose={() => setSel(null)} title={`${sel.name} (${sel.code})`} wide footer={<Btn onClick={() => setSel(null)}>Close</Btn>}>
          <div className="grid2 mb2">
            <div><div className="upp dim">Type / status</div><div className="flex aic gap6 mt1"><Chip value={sel.station_type} /><Chip value={sel.status} /></div></div>
            <div><div className="upp dim">Coordinates</div><div className="mono small mt1">{sel.latitude != null ? `${sel.latitude}, ${sel.longitude}` : "Not set"}</div></div>
            <div><div className="upp dim">Country</div><div className="mt1">{sel.country}</div></div>
            <div><div className="upp dim">Contact</div><pre className="small mt1" style={{ whiteSpace: "pre-wrap" }}>{sel.contact_information ? JSON.stringify(sel.contact_information, null, 2) : "—"}</pre></div>
          </div>
          <div className="banner banner-info" style={{ alignItems: "flex-start" }}><MapPin size={15} style={{ marginTop: 2 }} /> Station data is organization-scoped and station-scope grants (member_station_grants) govern who sees it.</div>
        </Modal>
      )}

      {showForm === "station" && (
        <Modal open onClose={() => setShowForm(null)} title="New station" wide
          footer={<><Btn onClick={() => setShowForm(null)}>Cancel</Btn><Btn variant="primary" disabled={busy} onClick={() => { setBusy(true); setTimeout(() => { setBusy(false); saveStation(); }, 200); }}><Snowflake size={15} /> Save station</Btn></>}>
          {busy ? <LoadingState /> : (
            <div className="grid2">
              <Field label="Name" required><input className="input" value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Code" required hint="e.g. BHARATI"><input className="input" value={form.code ?? ""} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().slice(0, 12) })} /></Field>
              <Field label="Type"><select className="select" value={form.station_type ?? ""} onChange={(e) => setForm({ ...form, station_type: e.target.value })}>{STATION_TYPES.map((x) => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Country"><input className="input" value={form.country ?? ""} onChange={(e) => setForm({ ...form, country: e.target.value })} /></Field>
              <Field label="Latitude"><input className="input" value={form.latitude ?? ""} onChange={(e) => setForm({ ...form, latitude: e.target.value })} placeholder="-69.410" /></Field>
              <Field label="Longitude"><input className="input" value={form.longitude ?? ""} onChange={(e) => setForm({ ...form, longitude: e.target.value })} placeholder="76.190" /></Field>
              <Field label="Status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{STATION_STATUS.map((x) => <option key={x}>{x}</option>)}</select></Field>
              <div style={{ gridColumn: "1 / -1" }}><Field label="Description"><textarea className="input" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
            </div>
          )}
        </Modal>
      )}

      {showForm === "location" && (
        <Modal open onClose={() => setShowForm(null)} title="New location" wide
          footer={<><Btn onClick={() => setShowForm(null)}>Cancel</Btn><Btn variant="primary" onClick={() => { saveLoc(); }}>Save location</Btn></>}>
          <div className="grid2">
            <Field label="Name" required><input className="input" value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Type"><select className="select" value={form.location_type ?? ""} onChange={(e) => setForm({ ...form, location_type: e.target.value })}>{LOC_TYPES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Latitude"><input className="input" value={form.latitude ?? ""} onChange={(e) => setForm({ ...form, latitude: e.target.value })} /></Field>
            <Field label="Longitude"><input className="input" value={form.longitude ?? ""} onChange={(e) => setForm({ ...form, longitude: e.target.value })} /></Field>
            <Field label="Station"><select className="select" value={form.station_id ?? ""} onChange={(e) => setForm({ ...form, station_id: e.target.value })}><option value="">— none —</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
            <Field label="Expedition"><select className="select" value={form.expedition_id ?? ""} onChange={(e) => setForm({ ...form, expedition_id: e.target.value })}><option value="">— none —</option>{expRef.list.map((r) => <option key={r.id} value={r.id}>{r.expedition_code}</option>)}</select></Field>
            <div style={{ gridColumn: "1 / -1" }}><Field label="Description"><textarea className="input" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
          </div>
          {!canLocEdit && <div className="banner banner-warn mt2">You do not have permission to create locations.</div>}
        </Modal>
      )}
    </div>
  );
}
