import React, { useMemo, useState } from "react";
import { Anchor, Boxes, Package, Plus } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, Tabs, EmptyState, useToast } from "../components/ui";
import { DataTable, useStationLabels, useExpeditionLabels } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { StatusSwitcher, RowActions, withOrg } from "../components/module";
import { fmtDate } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowCargoShipments, RowCargoItems } from "../types";

type Sh = RowCargoShipments & { id: string };
type It = RowCargoItems & { id: string };

const SHIPMENT_STATUS = ["PREPARING", "READY", "IN_TRANSIT", "IN_CUSTOMS", "DELIVERED", "PARTIAL", "LOST", "CANCELLED"];
const ITEM_STATUS = ["PENDING", "PACKED", "LOADED", "IN_TRANSIT", "RECEIVED", "DAMAGED", "LOST", "RETURNED"];
const ITEM_CATS = ["FOOD", "FUEL", "MEDICAL", "SCIENTIFIC", "BUILDING_MATERIAL", "VEHICLE_PART", "CLOTHING", "COMMUNICATION", "GENERAL"];

export default function CargoPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;
  const [tab, setTab] = useState("shipments");
  const [q, setQ] = useState("");
  const [selShipment, setSelShipment] = useState<Sh | null>(null);
  const [showForm, setShowForm] = useState<null | "shipment" | "item">(null);
  const [form, setForm] = useState<Record<string, string | null>>({});

  const shipments = useScopedRows("cargo_shipments", s) as Sh[];
  const items = useScopedRows("cargo_items", s) as It[];
  const canCreate = canAct(s, "cargo.create");
  const canUpd = canAct(s, "cargo.update");

  const station = useStationLabels(s.org.id);
  const exp = useExpeditionLabels(s.org.id);

  const filtered = useMemo(
    () =>
      shipments.filter((r) => {
        const text = `${r.tracking_number} ${r.carrier ?? ""} ${r.origin_text ?? ""} ${r.destination_text ?? ""}`.toLowerCase();
        return !q || text.includes(q.toLowerCase());
      }),
    [shipments, q],
  );

  const itemsOf = (sid: string) => items.filter((i) => i.shipment_id === sid);

  const openShipment = () => { setForm({ tracking_number: "", expedition_id: "", destination_station_id: "", origin_text: "", destination_text: "", carrier: "", shipment_type: "SEA", status: "PREPARING", dispatch_date: "", expected_arrival_date: "" }); setShowForm("shipment"); };
  const openItem = () => { setForm({ shipment_id: "", expedition_id: "", destination_station_id: "", item_code: "", name: "", category: "GENERAL", quantity: "1", unit: "UNITS", weight_kg: "", dimensions_cm: "", handling_requirements: "", status: "PENDING" }); setShowForm("item"); };

  const saveShipment = () => {
    if (!form.tracking_number) return toast.push("error", "Tracking number required.");
    const row = withOrg(s.org.id, { ...form, expedition_id: form.expedition_id || null, destination_station_id: form.destination_station_id || null, origin_location_id: null, dispatch_date: form.dispatch_date || null, expected_arrival_date: form.expected_arrival_date || null, created_by: s.user.id }) as Sh;
    demoStore.insert("cargo_shipments", row, s.org.id);
    demoStore.log(s.org.id, "SHIPMENT_CREATED", "cargo_shipment", row.id, { tracking: row.tracking_number }, s.user.id);
    toast.push("ok", "Shipment registered.");
    setShowForm(null);
  };
  const saveItem = () => {
    if (!form.shipment_id || !form.name) return toast.push("error", "Shipment + item name required.");
    const row = withOrg(s.org.id, { ...form, quantity: Number(form.quantity ?? 1), weight_kg: form.weight_kg ? Number(form.weight_kg) : null, expedition_id: form.expedition_id || null, destination_station_id: form.destination_station_id || null }) as It;
    demoStore.insert("cargo_items", row, s.org.id);
    demoStore.log(s.org.id, "CARGO_CREATED", "cargo_item", row.id, { code: row.item_code }, s.user.id);
    toast.push("ok", "Cargo item registered.");
    setShowForm(null);
  };

  return (
    <div>
      <PageHeader title="Cargo" sub="Shipments, tracking and item-level handling requirements."
        actions={canCreate && <Btn variant="primary" onClick={openShipment}><Plus size={15} /> New shipment</Btn>} />

      <Tabs tabs={[{ id: "shipments", label: `Shipments (${shipments.length})` }, { id: "items", label: `Cargo items (${items.length})` }]} active={tab} onChange={setTab} />

      <div className="panel mt2 mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search tracking / carrier / destination…" style={{ minWidth: 250 }} />
          {tab === "items" && canCreate && <Btn variant="secondary" size="sm" onClick={openItem}><Package size={14} /> Register item</Btn>}
        </div>
      </div>

      {tab === "shipments" ? (
        <DataTable
          rows={filtered}
          onRowClick={(r) => setSelShipment(r)}
          emptyTitle="No shipments"
          columns={[
            { key: "tracking", label: "Tracking", nowrap: true, sort: (r) => r.tracking_number, render: (r) => <b className="mono">{r.tracking_number}</b> },
            { key: "expedition", label: "Expedition", render: (r) => <span className="mono small">{exp.label(r.expedition_id)}</span> },
            { key: "route", label: "Route", render: (r) => <span className="small">{r.origin_text ?? "—"} → {r.destination_text ?? "—"}</span> },
            { key: "carrier", label: "Carrier", render: (r) => <span className="small dim">{r.carrier ?? "—"}</span> },
            { key: "arrival", label: "Expected arrival", nowrap: true, render: (r) => <span className="small dim">{r.expected_arrival_date ?? "—"}</span> },
            { key: "items", label: "Items", align: "center", render: (r) => <Chip tone="neutral">{itemsOf(r.id).length}</Chip> },
            { key: "status", label: "Status", render: (r) => canUpd ? <StatusSwitcher value={r.status} options={SHIPMENT_STATUS} onChange={(v) => { demoStore.update("cargo_shipments", r.id, { status: v, actual_arrival_date: v === "DELIVERED" ? new Date().toISOString().slice(0, 10) : null }); demoStore.log(s.org.id, "SHIPMENT_UPDATED", "cargo_shipment", r.id, { status: v }, s.user.id); toast.push("ok", `Shipment → ${v}`); }} /> : <Chip value={r.status} /> },
            { key: "_a", label: "", width: 40, render: (r) => <RowActions canEdit={canUpd} onView={() => setSelShipment(r)} onEdit={() => setSelShipment(r)} /> },
          ]}
        />
      ) : (
        <DataTable
          rows={items}
          emptyTitle="No cargo items"
          columns={[
            { key: "code", label: "Item code", nowrap: true, render: (r) => <b className="mono small">{r.item_code}</b> },
            { key: "name", label: "Item", sort: (r) => r.name, render: (r) => <span style={{ fontWeight: 600 }}>{r.name}</span> },
            { key: "shipment", label: "Shipment", render: (r) => <span className="mono small">{shipments.find((x) => x.id === r.shipment_id)?.tracking_number ?? "—"}</span> },
            { key: "category", label: "Category", render: (r) => <Chip value={r.category} /> },
            { key: "qty", label: "Qty", align: "right", render: (r) => <span className="mono">{String(r.quantity)} {r.unit}</span> },
            { key: "weight", label: "Weight (kg)", align: "right", render: (r) => <span className="mono small">{r.weight_kg ?? "—"}</span> },
            { key: "handling", label: "Handling", render: (r) => <span className="small dim">{r.handling_requirements ?? "—"}</span> },
            { key: "status", label: "Status", render: (r) => canUpd ? <StatusSwitcher value={r.status} options={ITEM_STATUS} onChange={(v) => { demoStore.update("cargo_items", r.id, { status: v }); demoStore.log(s.org.id, "CARGO_UPDATED", "cargo_item", r.id, { status: v }, s.user.id); }} /> : <Chip value={r.status} /> },
          ]}
        />
      )}

      {selShipment && (
        <Modal open onClose={() => setSelShipment(null)} title={`Shipment ${selShipment.tracking_number}`} wide
          footer={<><Btn variant="primary" onClick={() => setShowForm("item")}><Package size={14} /> Add item to shipment</Btn><Btn onClick={() => setSelShipment(null)}>Close</Btn></>}>
          <div className="grid2 mb2">
            <div><div className="upp dim">Status / type</div><div className="flex aic gap6 mt1"><Chip value={selShipment.status} /><Chip value={selShipment.shipment_type} /></div></div>
            <div><div className="upp dim">Carrier</div><div className="mt1">{selShipment.carrier ?? "—"}</div></div>
            <div><div className="upp dim">Route</div><div className="mt1">{selShipment.origin_text ?? "—"} → {selShipment.destination_text ?? "—"}</div></div>
            <div><div className="upp dim">Window</div><div className="small mt1">dispatch {fmtDate(selShipment.dispatch_date)} · expected {fmtDate(selShipment.expected_arrival_date)} · actual {fmtDate(selShipment.actual_arrival_date)}</div></div>
            <div><div className="upp dim">Expedition</div><div className="mono small mt1">{exp.label(selShipment.expedition_id)}</div></div>
            <div><div className="upp dim">Destination station</div><div className="mt1">{station.label(selShipment.destination_station_id)}</div></div>
          </div>
          <div className="upp dim mb1">Items in this shipment ({itemsOf(selShipment.id).length})</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {itemsOf(selShipment.id).map((i) => (
              <div key={i.id} className="flex aic gap8" style={{ border: "1px solid var(--line)", padding: "6px 10px", borderRadius: 8 }}>
                <div className="grow"><b className="small">{i.name}</b> <span className="dim small mono"> · {i.item_code}</span></div>
                <span className="small mono">{String(i.quantity)} {i.unit}</span>
                <Chip value={i.status} />
              </div>
            ))}
            {itemsOf(selShipment.id).length === 0 && <EmptyState title="No items yet" body="Register cargo items against this shipment." />}
          </div>
        </Modal>
      )}

      {showForm === "shipment" && (
        <Modal open onClose={() => setShowForm(null)} title="Register shipment" wide
          footer={<><Btn onClick={() => setShowForm(null)}>Cancel</Btn><Btn variant="primary" onClick={saveShipment}><Anchor size={15} /> Save shipment</Btn></>}>
          <div className="grid2">
            <Field label="Tracking number" required><input className="input" value={form.tracking_number ?? ""} onChange={(e) => setForm({ ...form, tracking_number: e.target.value.toUpperCase() })} /></Field>
            <Field label="Shipment type"><select className="select" value={form.shipment_type ?? ""} onChange={(e) => setForm({ ...form, shipment_type: e.target.value })}><option>SEA</option><option>AIR</option><option>LAND</option><option>MULTI_LEG</option><option>OTHER</option></select></Field>
            <Field label="Expedition"><select className="select" value={form.expedition_id ?? ""} onChange={(e) => setForm({ ...form, expedition_id: e.target.value })}><option value="">— none —</option>{exp.list.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}</select></Field>
            <Field label="Destination station"><select className="select" value={form.destination_station_id ?? ""} onChange={(e) => setForm({ ...form, destination_station_id: e.target.value })}><option value="">— none —</option>{station.list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Origin"><input className="input" value={form.origin_text ?? ""} onChange={(e) => setForm({ ...form, origin_text: e.target.value })} /></Field>
            <Field label="Destination"><input className="input" value={form.destination_text ?? ""} onChange={(e) => setForm({ ...form, destination_text: e.target.value })} /></Field>
            <Field label="Carrier"><input className="input" value={form.carrier ?? ""} onChange={(e) => setForm({ ...form, carrier: e.target.value })} /></Field>
            <Field label="Dispatch date"><input className="input" type="date" value={form.dispatch_date ?? ""} onChange={(e) => setForm({ ...form, dispatch_date: e.target.value })} /></Field>
            <Field label="Expected arrival"><input className="input" type="date" value={form.expected_arrival_date ?? ""} onChange={(e) => setForm({ ...form, expected_arrival_date: e.target.value })} /></Field>
            <Field label="Status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{SHIPMENT_STATUS.map((x) => <option key={x}>{x}</option>)}</select></Field>
          </div>
        </Modal>
      )}

      {showForm === "item" && (
        <Modal open onClose={() => setShowForm(null)} title="Register cargo item"
          footer={<><Btn onClick={() => setShowForm(null)}>Cancel</Btn><Btn variant="primary" onClick={saveItem}><Boxes size={15} /> Save item</Btn></>}>
          <div className="grid2">
            <Field label="Shipment" required><select className="select" value={form.shipment_id ?? ""} onChange={(e) => { const sid = e.target.value; const ship = shipments.find((x) => x.id === sid); setForm({ ...form, shipment_id: sid, expedition_id: ship?.expedition_id ?? null, destination_station_id: ship?.destination_station_id ?? null }); }}><option value="">Choose shipment…</option>{shipments.map((x) => <option key={x.id} value={x.id}>{x.tracking_number}</option>)}</select></Field>
            <Field label="Item code"><input className="input" value={form.item_code ?? ""} onChange={(e) => setForm({ ...form, item_code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Name" required><input className="input" value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Category"><select className="select" value={form.category ?? ""} onChange={(e) => setForm({ ...form, category: e.target.value })}>{ITEM_CATS.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Quantity"><input className="input" type="number" value={form.quantity ?? ""} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
            <Field label="Unit"><input className="input" value={form.unit ?? ""} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
            <Field label="Weight (kg)"><input className="input" type="number" value={form.weight_kg ?? ""} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} /></Field>
            <Field label="Dimensions (cm)"><input className="input" value={form.dimensions_cm ?? ""} onChange={(e) => setForm({ ...form, dimensions_cm: e.target.value })} /></Field>
            <div style={{ gridColumn: "1 / -1" }}><Field label="Handling requirements" hint="fragile / temperature / hazmat…"><input className="input" value={form.handling_requirements ?? ""} onChange={(e) => setForm({ ...form, handling_requirements: e.target.value })} /></Field></div>
            <Field label="Status"><select className="select" value={form.status ?? ""} onChange={(e) => setForm({ ...form, status: e.target.value })}>{ITEM_STATUS.map((x) => <option key={x}>{x}</option>)}</select></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
