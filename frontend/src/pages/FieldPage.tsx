import React, { useMemo } from "react";
import { Radio, Siren, Users, MapPin, LifeBuoy } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Chip, EmptyState, useToast, Btn } from "../components/ui";
import { useScopedRows, useOrgRows, demoStore } from "../lib/demo/store";
import { useStationLabels, useExpeditionLabels, usePersonnelLabels } from "../components/table";
import { canAct } from "../lib/rbac";
import { PHASE_STATUSES, INCIDENT_STATUSES, pretty, fmtDate } from "../lib/constants";
import { StatusSwitcher } from "../components/module";
import type { RowExpeditions } from "../types";

export default function FieldPage() {
  const auth = useAuth();
  const s = auth.session!;
  const toast = useToast();
  const expeditions = useScopedRows("expeditions", s) as (RowExpeditions & { id: string })[];
  const phases = useOrgRows("expedition_phases", s.org.id);
  const incidents = useScopedRows("incidents", s);
  const deployments = useOrgRows("member_deployments", s.org.id);
  const locations = useScopedRows("locations", s);

  const canUpd = canAct(s, "expeditions.update");
  const canInc = canAct(s, "incidents.update");

  const expRef = useExpeditionLabels(s.org.id);
  const stationRef = useStationLabels(s.org.id);
  const persRef = usePersonnelLabels(s.org.id);

  const activeExps = useMemo(() => expeditions.filter((e) => !["COMPLETED", "CANCELLED", "DRAFT"].includes(e.status ?? "")), [expeditions]);
  const openIncidents = incidents.filter((i) => !["RESOLVED", "CLOSED"].includes(i.status as string));
  const phaseIndex = useMemo(() => {
    const m = new Map<string, { phase: string; status: string; id: string }[]>();
    for (const p of phases as { expedition_id: string; phase: string; status: string; id: string }[]) {
      const arr = m.get(p.expedition_id) ?? [];
      arr.push(p);
      m.set(p.expedition_id, arr);
    }
    return m;
  }, [phases]);
  const deployed = deployments.filter((d) => ["DEPLOYED", "IN_TRANSIT"].includes(d.status as string));

  return (
    <div>
      <PageHeader
        title="Field Operations"
        sub="Expedition lifecycle monitors, monitoring & emergency response."
        actions={<Chip value={`${openIncidents.length} open incidents`} tone={openIncidents.length ? "danger" : "ok"} />}
      />

      <div className="grid3" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)" }}>
        {/* lifecycle column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="flex aic gap8 upp dim"><Radio size={14} /> Expedition lifecycle monitor</div>
          {activeExps.length === 0 && <EmptyState title="No active expeditions" body="Lifecycle monitoring begins when an expedition leaves DRAFT." />}
          {activeExps.map((e) => {
            const ph = (phaseIndex.get(e.id) ?? []).sort((a, b) => {
              const order = ["PLANNING", "RESOURCE_ALLOCATION", "PERSONNEL_ASSIGNMENT", "CARGO_PREPARATION", "TRANSPORT", "RECEIVING", "INVENTORY", "ASSET_MANAGEMENT", "FIELD_OPERATIONS", "MONITORING", "EMERGENCY_RESPONSE", "RETURN_RECOVERY", "REPORTING"];
              return order.indexOf(a.phase) - order.indexOf(b.phase);
            });
            const done = ph.filter((p) => p.status === "COMPLETED").length;
            const current = ph.find((p) => p.status === "IN_PROGRESS");
            return (
              <div key={e.id} className="panel">
                <div className="panel-head">
                  <Radio size={15} />
                  <div className="grow"><b className="mono">{e.expedition_code}</b> — {e.name}</div>
                  <Chip value={e.status} />
                </div>
                <div style={{ padding: 14 }}>
                  <div className="flex aic gap12 mb2">
                    <div className="progress grow"><span style={{ width: `${ph.length ? Math.round((done / ph.length) * 100) : 0}%` }} /></div>
                    <span className="small dim">{done}/{ph.length} phases complete</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    {ph.map((p, idx) => {
                      const isCurrent = p.id === current?.id;
                      return (
                        <div key={p.id} className="flex aic gap10" style={{ border: isCurrent ? "1px solid var(--accent)" : "1px solid var(--line)", background: isCurrent ? "var(--accent-bg)" : undefined, borderRadius: 8, padding: "5px 8px", boxShadow: isCurrent ? "var(--glow)" : undefined }}>
                          <span className="mono small dim" style={{ width: 22 }}>{idx + 1}</span>
                          <div className="grow" style={{ fontWeight: isCurrent ? 700 : 500, fontSize: 13 }}>
                            {pretty(p.phase)}
                            {isCurrent && <span className="chip c-accent" style={{ marginLeft: 8 }}>current</span>}
                          </div>
                          {canUpd ? (
                            <StatusSwitcher value={p.status} options={PHASE_STATUSES} title="Advance phase"
                              onChange={(v) => { demoStore.update("expedition_phases", p.id, { status: v }); demoStore.log(s.org.id, "PHASE_UPDATED", "expedition_phase", p.id, { expedition: e.expedition_code, phase: p.phase, to: v }, s.user.id); toast.push("ok", `${pretty(p.phase)} → ${v}`); }} />
                          ) : <Chip value={p.status} />}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* right rail */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="panel">
            <div className="panel-head"><Siren size={15} /> Emergency response · open incidents</div>
            <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {openIncidents.length === 0 && <EmptyState title="No active incidents" />}
              {openIncidents.map((i) => (
                <div key={i.id as string} className="card" style={{ padding: 10 }}>
                  <div className="flex aic jcsb gap8">
                    <b className="mono small">{i.incident_number as string}</b>
                    <Chip value={i.severity as string} />
                  </div>
                  <div style={{ fontWeight: 600, margin: "4px 0" }}>{i.title as string}</div>
                  <div className="small dim mb1">{stationRef.label(i.station_id as string)} · {pretty(i.category as string)}</div>
                  {canInc && (
                    <div className="flex aic jcsb wrap gap8">
                      <StatusSwitcher value={i.status as string} options={INCIDENT_STATUSES} onChange={(v) => { demoStore.update("incidents", i.id as string, { status: v }); demoStore.log(s.org.id, "INCIDENT_UPDATED", "incident", i.id as string, { status: v }, s.user.id); }} />
                      <Btn size="sm" variant={String(i.severity) === "CRITICAL" ? "danger" : "secondary"}
                        onClick={() => { const next = String(i.severity) === "CRITICAL" ? "CRITICAL" : String(i.severity) === "HIGH" ? "CRITICAL" : "HIGH"; demoStore.update("incidents", i.id as string, { severity: next }); demoStore.log(s.org.id, "INCIDENT_UPDATED", "incident", i.id as string, { escalated: true }, s.user.id); toast.push("warn", `${i.incident_number as string} escalated to ${next}`); }}>
                        <LifeBuoy size={13} /> Escalate
                      </Btn>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><Users size={15} /> Deployed personnel</div>
            <div style={{ padding: 12 }}>
              {deployed.length === 0 && <EmptyState title="Nobody deployed" />}
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {deployed.map((d) => (
                  <div key={d.id as string} className="flex aic jcsb gap8" style={{ fontSize: 13 }}>
                    <span style={{ fontWeight: 600 }}>{persRef.label(d.personnel_id as string)}</span>
                    <span className="mono small dim">{expRef.label(d.expedition_id as string)}</span>
                    <Chip value={d.status as string} />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><MapPin size={15} /> Field sites & waypoints</div>
            <div style={{ padding: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {locations.slice(0, 8).map((l) => (
                  <div key={l.id as string} className="flex aic gap8" style={{ fontSize: 13 }}>
                    <span className="mono small dim" style={{ width: 70 }}>{l.location_type as string}</span>
                    <span className="grow" style={{ fontWeight: 500 }}>{l.name as string}</span>
                    {l.latitude != null && <span className="mono small dim">{(l.latitude as number).toFixed(2)}, {(l.longitude as number).toFixed(2)}</span>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="small dim mt2">
        Lifecycle: expedition {fmtDate(expeditions[0]?.start_date)} · monitoring tick reflects the last data update in this session.
      </div>
    </div>
  );
}
