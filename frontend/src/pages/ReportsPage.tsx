import React, { useMemo, useState } from "react";
import { FileBarChart2, Download, FileJson, Printer } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Btn, Chip, Field, EmptyState, useToast } from "../components/ui";
import { useOrgRows, useDemoVersion, demoStore } from "../lib/demo/store";
import { useExpeditionLabels } from "../components/table";

type ReportKind = "EXPEDITION" | "CARGO" | "ASSETS" | "INVENTORY" | "INCIDENTS" | "PERSONNEL" | "AUDIT";

const KIND_LABEL: Record<ReportKind, string> = {
  EXPEDITION: "Expedition programme summary",
  CARGO: "Cargo & shipment status",
  ASSETS: "Asset & maintenance report",
  INVENTORY: "Inventory & stock levels",
  INCIDENTS: "Incident register",
  PERSONNEL: "Personnel & deployments",
  AUDIT: "Audit trail extract",
};

export default function ReportsPage() {
  const auth = useAuth();
  const s = auth.session!;
  const toast = useToast();
  useDemoVersion();
  const [kind, setKind] = useState<ReportKind>("EXPEDITION");
  const [expeditionId, setExpeditionId] = useState("");
  const [generated, setGenerated] = useState<{ at: string; kind: ReportKind; json: Record<string, unknown> } | null>(null);

  const stations = useOrgRows("stations", s.org.id);
  const expeditions = useOrgRows("expeditions", s.org.id);
  const personnel = useOrgRows("personnel", s.org.id);
  const shipments = useOrgRows("cargo_shipments", s.org.id);
  const cargoItems = useOrgRows("cargo_items", s.org.id);
  const assets = useOrgRows("assets", s.org.id);
  const inventory = useOrgRows("inventory_items", s.org.id);
  const incidents = useOrgRows("incidents", s.org.id);
  const tasks = useOrgRows("tasks", s.org.id);
  const audit = useOrgRows("audit_logs", s.org.id);
  const expRef = useExpeditionLabels(s.org.id);

  const scopeRows = <T extends { expedition_id?: string | null }>(rows: T[]): T[] =>
    expeditionId ? rows.filter((r) => r.expedition_id === expeditionId) : rows;

  const build = (): Record<string, unknown> => {
    const generatedAt = new Date().toISOString();
    const base = { report: KIND_LABEL[kind], organization: s.org.name, generatedAt, scope: expeditionId ? expRef.label(expeditionId) : "All expeditions", generator: `TRAXIS demo (role ${s.membership.primaryRole})` };
    switch (kind) {
      case "EXPEDITION": {
        const exps = expeditions.filter((e) => !expeditionId || e.id === expeditionId);
        return {
          ...base,
          sections: {
            expeditions: exps,
            active: exps.filter((e) => e.status === "ACTIVE").length,
            personnelDeployed: scopeRows(deploymentsRows()).length,
          },
        };
      }
      case "CARGO": {
        const ship = scopeRows(shipments);
        const itemSet = cargoItems.filter((c) => !expeditionId || ship.some((x) => x.id === c.shipment_id));
        return { ...base, shipments: ship, items: itemSet, itemsInTransit: itemSet.filter((i) => i.status === "IN_TRANSIT").length };
      }
      case "ASSETS":
        return { ...base, assets: assets as unknown[], maintenanceDue: (assets as { next_maintenance_date?: string | null }[]).filter((a) => a.next_maintenance_date && new Date(a.next_maintenance_date).getTime() < Date.now() + 30 * 86400e3) };
      case "INVENTORY":
        return { ...base, inventory: inventory as unknown[], alerts: (inventory as { status: string }[]).filter((i) => i.status === "LOW_STOCK" || i.status === "OUT_OF_STOCK") };
      case "INCIDENTS": {
        const inc = scopeRows(incidents);
        return { ...base, incidents: inc as unknown[], open: inc.filter((i) => i.status !== "CLOSED" && i.status !== "RESOLVED") };
      }
      case "PERSONNEL":
        return { ...base, personnel: personnel as unknown[], stations: stations as unknown[] };
      case "AUDIT":
        return { ...base, audit: audit as unknown[] };
    }
  };

  function deploymentsRows() {
    return demoStore.list("member_deployments");
  }

  const dataForJson = generated?.json;

  const downloadJson = () => {
    if (!dataForJson) return;
    const blob = new Blob([JSON.stringify(dataForJson, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `traxis-report-${kind.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.push("ok", "Report exported (JSON).");
  };

  const print = () => window.print();

  return (
    <div>
      <PageHeader title="Reports" sub="Operational summaries computed from the current dataset." actions={<><Btn variant="secondary" onClick={print}><Printer size={15} /> Print</Btn></>} />

      <div className="grid3" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1.6fr)" }}>
        <div className="card card-pad" style={{ alignSelf: "start" }}>
          <div className="flex aic gap8 mb2" style={{ fontWeight: 700 }}><FileBarChart2 size={16} /> Generate report</div>
          <div className="grid2" style={{ gridTemplateColumns: "1fr" }}>
            <Field label="Report type">
              <select className="select" value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>
                {(Object.keys(KIND_LABEL) as ReportKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </Field>
            <Field label="Scope — expedition">
              <select className="select" value={expeditionId} onChange={(e) => setExpeditionId(e.target.value)}>
                <option value="">All expeditions</option>
                {expeditions.map((e) => <option key={e.id as string} value={e.id as string}>{(e as { expedition_code: string }).expedition_code}</option>)}
              </select>
            </Field>
          </div>
          <Btn variant="primary" className="btn-block mt2"
            onClick={() => {
              const json = build();
              setGenerated({ at: new Date().toISOString(), kind, json });
              demoStore.log(s.org.id, "REPORT_GENERATED", "report", null, { kind }, s.user.id);
              toast.push("ok", "Report generated.");
            }}>
            <FileBarChart2 size={15} /> Generate
          </Btn>
          {dataForJson && <Btn variant="ghost" className="btn-block mt1" onClick={downloadJson}><Download size={14} /> Export JSON</Btn>}
          {dataForJson && <Btn variant="ghost" className="btn-block mt1" onClick={() => { const blob = new Blob([csvOf(dataForJson)], { type: "text/csv" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "traxis-report.csv"; a.click(); }}><FileJson size={14} /> Export CSV</Btn>}
        </div>

        <div>
          {!generated && <EmptyState title="No report generated yet" body="Choose a report type and scope, then press Generate." />}
          {generated && (
            <div className="panel">
              <div className="panel-head">
                <FileBarChart2 size={16} />
                <b>{KIND_LABEL[generated.kind]}</b>
                <span className="grow" />
                <span className="small dim">generated {new Date(generated.at).toLocaleTimeString()}</span>
              </div>
              <pre className="small" style={{ padding: 16, maxHeight: 560, overflow: "auto", whiteSpace: "pre-wrap", fontFamily: "var(--mono)", fontSize: 12 }}>
                {JSON.stringify(generated.json, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function csvOf(obj: Record<string, unknown>): string {
  const rows: unknown[][] = [];
  const walk = (o: unknown, path: string) => {
    if (Array.isArray(o)) {
      o.forEach((item) => walk(item, path));
    } else if (o && typeof o === "object") {
      const first = o as Record<string, unknown>;
      if (!Array.isArray(first) && typeof first.id !== "undefined" && !Array.isArray(Object.values(first)[0])) {
        rows.push([path, JSON.stringify(first)]);
      }
      for (const [k, v] of Object.entries(first)) {
        if (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { id?: unknown }).id !== "undefined") walk(v, `${path}/${k}`);
      }
    } else {
      rows.push([path, String(o)]);
    }
  };
  walk(obj, "");
  const lines = [["path", "value"], ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))];
  return lines.join("\n");
}
