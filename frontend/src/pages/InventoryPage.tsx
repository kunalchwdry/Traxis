import React, { useMemo, useState } from "react";
import { Boxes, Plus, RefreshCw } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Modal, Field, SearchBox, Tabs, EmptyState, useToast } from "../components/ui";
import { DataTable, useStationLabels, useExpeditionLabels, userNameOf } from "../components/table";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { RowActions, withOrg } from "../components/module";
import { relTime } from "../lib/constants";
import { canAct } from "../lib/rbac";
import type { RowInventoryItems, RowInventoryTransactions } from "../types";

type Iv = RowInventoryItems & { id: string };
type Tx = RowInventoryTransactions & { id: string };

const CATS = ["FOOD", "FUEL", "MEDICAL", "SPARE_PART", "STATION_SUPPLY", "CONSUMABLE"];
const TX_TYPE = ["RESTOCK", "ISSUE", "TRANSFER", "ADJUST"];

export default function InventoryPage() {
  const auth = useAuth();
  const toast = useToast();
  const s = auth.session!;
  const [tab, setTab] = useState("stock");
  const [q, setQ] = useState("");
  const [catF, setCatF] = useState("");
  const [sel, setSel] = useState<Iv | null>(null);
  const [showItem, setShowItem] = useState(false);
  const [showTx, setShowTx] = useState<null | "RESTOCK" | "ISSUE" | "TRANSFER" | "ADJUST">(null);
  const [form, setForm] = useState<Record<string, string | null>>({});

  const items = useScopedRows("inventory_items", s) as Iv[];
  const txs = useScopedRows("inventory_transactions", s) as Tx[];
  const canCreate = canAct(s, "inventory.create");
  const canUpd = canAct(s, "inventory.update");

  const station = useStationLabels(s.org.id);
  const exp = useExpeditionLabels(s.org.id);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const filtered = useMemo(
    () =>
      items.filter((r) => {
        const text = `${r.item_code} ${r.name} ${r.category}`.toLowerCase();
        if (q && !text.includes(q.toLowerCase())) return false;
        if (catF && r.category !== catF) return false;
        return true;
      }),
    [items, q, catF],
  );

  const saveItem = () => {
    if (!form.item_code || !form.name) return toast.push("error", "Item code + name required.");
    const row = withOrg(s.org.id, {
      ...form, quantity: Number(form.quantity ?? 0), minimum_stock: Number(form.minimum_stock ?? 0),
      maximum_stock: form.maximum_stock ? Number(form.maximum_stock) : null, unit: form.unit ?? "UNITS",
      station_id: form.station_id || null, storage_location: form.storage_location || null,
      status: Number(form.quantity ?? 0) <= 0 ? "OUT_OF_STOCK" : Number(form.quantity ?? 0) < Number(form.minimum_stock ?? 0) ? "LOW_STOCK" : "ACTIVE",
    }) as Iv;
    demoStore.insert("inventory_items", row, s.org.id);
    demoStore.log(s.org.id, "INVENTORY_CREATED", "inventory_item", row.id, { code: row.item_code }, s.user.id);
    toast.push("ok", "Stock item added.");
    setShowItem(false);
  };

  const applyTx = () => {
    if (!sel) return;
    const qtyRaw = Number(form.quantity ?? 0);
    if (!qtyRaw || !showTx) return toast.push("error", "Quantity must be non-zero.");
    const signed = showTx === "RESTOCK" ? Math.abs(qtyRaw) : -Math.abs(qtyRaw);
    const item = itemById.get(sel.id)!;
    const newQty = Math.max(0, Number(item.quantity) + signed);
    demoStore.insert("inventory_transactions", {
      item_id: sel.id, transaction_type: showTx, quantity: signed, source: form.source || null, destination: form.destination || null,
      performed_by: s.user.id, expedition_id: form.expedition_id || null, station_id: form.station_id || sel.station_id || null,
      transaction_date: new Date().toISOString(), notes: form.notes || null,
    }, s.org.id);
    demoStore.update("inventory_items", sel.id, {
      quantity: newQty,
      status: newQty <= 0 ? "OUT_OF_STOCK" : newQty <= Number(item.minimum_stock) ? "LOW_STOCK" : "ACTIVE",
    });
    demoStore.log(s.org.id, "INVENTORY_UPDATED", "inventory_item", sel.id, { tx: showTx, delta: signed }, s.user.id);
    toast.push("ok", `${showTx} recorded — new balance ${newQty} ${item.unit}`);
    setShowTx(null);
  };

  return (
    <div>
      <PageHeader title="Inventory" sub="Stock levels, reorder alerts and full transaction history."
        actions={canCreate && <Btn variant="primary" onClick={() => { setForm({ item_code: "", name: "", category: "CONSUMABLE", unit: "UNITS", quantity: "0", minimum_stock: "0", maximum_stock: "", storage_location: "" }); setShowItem(true); }}><Plus size={15} /> Add stock item</Btn>} />

      <Tabs tabs={[{ id: "stock", label: `Stock (${items.length})` }, { id: "tx", label: `Transactions (${txs.length})` }]} active={tab} onChange={setTab} />

      <div className="panel mt2 mb2">
        <div className="panel-head">
          <SearchBox value={q} onChange={setQ} placeholder="Search item code / name…" style={{ minWidth: 240 }} />
          <select className="select" style={{ width: "auto" }} value={catF} onChange={(e) => setCatF(e.target.value)}>
            <option value="">All categories</option>
            {CATS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </div>
      </div>

      {tab === "stock" ? (
        <DataTable
          rows={filtered}
          onRowClick={(r) => setSel(r)}
          emptyTitle="No stock items"
          columns={[
            { key: "code", label: "Item code", nowrap: true, render: (r) => <b className="mono small">{r.item_code}</b> },
            { key: "name", label: "Item", sort: (r) => r.name, render: (r) => <span style={{ fontWeight: 600 }}>{r.name}</span> },
            { key: "category", label: "Category", render: (r) => <Chip value={r.category} /> },
            { key: "stock", label: "On hand", align: "right", render: (r) => {
              const low = Number(r.quantity) <= Number(r.minimum_stock);
              return <span className="mono" style={{ color: low ? "var(--warn)" : undefined, fontWeight: 700 }}>{String(r.quantity)} <span className="dim">{r.unit}</span></span>;
            } },
            { key: "band", label: "Min–Max", render: (r) => <span className="small dim mono">{String(r.minimum_stock)}–{r.maximum_stock ?? "∞"}</span> },
            { key: "station", label: "Station / store", render: (r) => <span className="small">{station.label(r.station_id)}{r.storage_location ? ` · ${r.storage_location}` : ""}</span> },
            { key: "status", label: "Status", render: (r) => <Chip value={r.status} /> },
            { key: "_a", label: "", width: 40, render: (r) => <RowActions canEdit={canUpd} onView={() => setSel(r)} onEdit={() => setSel(r)} /> },
          ]}
        />
      ) : (
        <DataTable
          rows={txs.slice().sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)))}
          emptyTitle="No transactions yet"
          columns={[
            { key: "when", label: "When", render: (r) => <span className="small dim">{relTime(r.transaction_date)}</span> },
            { key: "type", label: "Type", render: (r) => <Chip value={r.transaction_type} /> },
            { key: "item", label: "Item", render: (r) => <span style={{ fontWeight: 600 }}>{itemById.get(r.item_id)?.name ?? "—"}</span> },
            { key: "qty", label: "Delta", align: "right", render: (r) => <span className="mono" style={{ color: Number(r.quantity) > 0 ? "var(--ok)" : "var(--danger)", fontWeight: 700 }}>{Number(r.quantity) > 0 ? "+" : ""}{String(r.quantity)}</span> },
            { key: "src", label: "Source → Destination", render: (r) => <span className="small dim">{r.source ?? "—"} → {r.destination ?? "—"}</span> },
            { key: "by", label: "Performed by", render: (r) => <span className="small">{userNameOf(r.performed_by)}</span> },
            { key: "ctx", label: "Expedition", render: (r) => <span className="mono small">{exp.label(r.expedition_id)}</span> },
          ]}
        />
      )}

      {sel && (
        <Modal open onClose={() => setSel(null)} title={`${sel.item_code} — ${sel.name}`} wide
          footer={<>
            {canCreate && <Btn variant="primary" size="sm" onClick={() => setShowTx("RESTOCK")}><RefreshCw size={14} /> New transaction</Btn>}
            <Btn onClick={() => setSel(null)}>Close</Btn>
          </>}>
          <div className="grid3 mb2">
            <div className="card card-pad"><div className="upp dim">On hand</div><div style={{ fontSize: 26, fontFamily: "var(--mono)", fontWeight: 750 }}>{String(sel.quantity)} <span className="small dim">{sel.unit}</span></div></div>
            <div className="card card-pad"><div className="upp dim">Min / Max</div><div className="mono mt1">{String(sel.minimum_stock)} / {sel.maximum_stock ?? "∞"}</div></div>
            <div className="card card-pad"><div className="upp dim">Status</div><div className="mt1"><Chip value={sel.status} /></div></div>
          </div>
          <dl className="kv">
            <dt>Category</dt><dd>{sel.category}</dd>
            <dt>Station / storage</dt><dd>{station.label(sel.station_id)} · {sel.storage_location ?? "—"}</dd>
            <dt>Recent balance</dt><dd>{txs.filter((t) => t.item_id === sel.id).length} transactions</dd>
          </dl>
        </Modal>
      )}

      {showItem && (
        <Modal open onClose={() => setShowItem(false)} title="Add stock item" wide
          footer={<><Btn onClick={() => setShowItem(false)}>Cancel</Btn><Btn variant="primary" onClick={saveItem}><Boxes size={15} /> Save item</Btn></>}>
          <div className="grid2">
            <Field label="Item code" required><input className="input" value={form.item_code ?? ""} onChange={(e) => setForm({ ...form, item_code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Name" required><input className="input" value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Category"><select className="select" value={form.category ?? ""} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Unit"><input className="input" value={form.unit ?? ""} onChange={(e) => setForm({ ...form, unit: e.target.value.toUpperCase() })} /></Field>
            <Field label="Opening quantity"><input className="input" type="number" value={form.quantity ?? ""} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
            <Field label="Minimum stock"><input className="input" type="number" value={form.minimum_stock ?? ""} onChange={(e) => setForm({ ...form, minimum_stock: e.target.value })} /></Field>
            <Field label="Maximum stock"><input className="input" type="number" value={form.maximum_stock ?? ""} onChange={(e) => setForm({ ...form, maximum_stock: e.target.value })} /></Field>
            <Field label="Station"><select className="select" value={form.station_id ?? ""} onChange={(e) => setForm({ ...form, station_id: e.target.value })}><option value="">— central / none —</option>{station.list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Storage location"><input className="input" value={form.storage_location ?? ""} onChange={(e) => setForm({ ...form, storage_location: e.target.value })} /></Field>
          </div>
        </Modal>
      )}

      {showTx && sel && (
        <Modal open onClose={() => setShowTx(null)} title={`${showTx} — ${sel.name}`}
          footer={<><Btn onClick={() => setShowTx(null)}>Cancel</Btn><Btn variant="primary" onClick={applyTx}>Record {showTx}</Btn></>}>
          <div className="grid2">
            <Field label="Quantity (signed)" hint={showTx === "RESTOCK" ? "inflow — positive" : "outflow — negative"}>
              <input className="input" type="number" value={form.quantity ?? ""} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </Field>
            {showTx === "TRANSFER" && (
              <>
                <Field label="Source station"><select className="select" value={form.source ?? ""} onChange={(e) => setForm({ ...form, source: e.target.value })}><option value="">— none —</option>{station.list.map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}</select></Field>
                <Field label="Destination station"><select className="select" value={form.destination ?? ""} onChange={(e) => setForm({ ...form, destination: e.target.value })}><option value="">— none —</option>{station.list.map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}</select></Field>
              </>
            )}
            {showTx !== "TRANSFER" && (
              <Field label={showTx === "RESTOCK" ? "Source (supplier / shipment)" : "Destination (field / expedition)"}>
                <input className="input" value={form.source ?? ""} onChange={(e) => setForm({ ...form, source: e.target.value })} />
              </Field>
            )}
            <Field label="Expedition (optional)"><select className="select" value={form.expedition_id ?? ""} onChange={(e) => setForm({ ...form, expedition_id: e.target.value })}><option value="">— none —</option>{exp.list.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}</select></Field>
            <div style={{ gridColumn: "1 / -1" }}><Field label="Notes"><textarea className="input" value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
