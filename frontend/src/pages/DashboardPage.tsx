import { useNavigate } from "react-router-dom";
import {
  AlertTriangle, ArrowRight, Boxes, ClipboardList, Compass,
  Flag, Fuel, HardHat, Satellite, Siren, Users,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { StatCard, Chip, Btn, EmptyState } from "../components/ui";
import { useScopedRows, useOrgRows, useDemoVersion } from "../lib/demo/store";
import { useStationLabels, useExpeditionLabels } from "../components/table";
import { canAct } from "../lib/rbac";
import { SatelliteGlyph, StarField } from "../components/SpaceBits";
import { chipCls, relTime, fmtDate } from "../lib/constants";

type R = Record<string, unknown>;

export default function DashboardPage() {
  const auth = useAuth();
  const nav = useNavigate();
  useDemoVersion();
  const s = auth.session;
  if (!s) return null;

  const stations = useScopedRows("stations", s) as R[];
  const expeditions = useScopedRows("expeditions", s) as R[];
  const phases = useOrgRows("expedition_phases", s.org.id) as R[];
  const personnel = useScopedRows("personnel", s) as R[];
  const shipments = useScopedRows("cargo_shipments", s) as R[];
  const assets = useScopedRows("assets", s) as R[];
  const inventory = useScopedRows("inventory_items", s) as R[];
  const incidents = useScopedRows("incidents", s) as R[];
  const tasks = useScopedRows("tasks", s) as R[];
  const requests = useOrgRows("access_requests", s.org.id) as R[];

  const expRef = useExpeditionLabels(s.org.id);
  const stationRef = useStationLabels(s.org.id);

  const activeExps = expeditions.filter((e) => ["ACTIVE", "IN_TRANSIT", "RECEIVING"].includes(e.status as string));
  const openIncidents = incidents.filter((i) => ["OPEN", "INVESTIGATING", "MITIGATED"].includes(i.status as string));
  const inTransit = shipments.filter((sh) => sh.status === "IN_TRANSIT");
  const lowStock = inventory.filter((i) => i.status === "LOW_STOCK" || i.status === "OUT_OF_STOCK");
  const myOpenTasks = tasks.filter((t) => t.assigned_to === s.user.id && !["COMPLETED", "CANCELLED"].includes(t.status as string));
  const pendingRequests = requests.filter((r) => r.status === "PENDING");

  const phaseDoneFor = (expId: string) => {
    const list = phases.filter((p) => p.expedition_id === expId);
    const done = list.filter((p) => p.status === "COMPLETED").length;
    return { done, total: list.length };
  };

  const primary = activeExps[0];
  const primaryPhases = primary ? phases.filter((p) => p.expedition_id === primary.id) : [];

  const canReview = canAct(s, "access_requests.read") || canAct(s, "users.read");

  const deployedPersonnel = personnel.filter((p) => ["DEPLOYED", "IN_TRANSIT"].includes(p.status as string)).length;
  const maint = assets.filter((a) => a.status === "IN_MAINTENANCE").length;

  return (
    <div>
      {/* ============ satellite operations hero ============ */}
      <section className="dash-hero">
        <div className="dh-layer" aria-hidden="true">
          <StarField count={54} seed={11} />
          <div className="dh-horizon">
            <svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 1000 500">
              <ellipse className="crust-glow" cx="500" cy="500" rx="560" ry="240" />
              <path className="gridz" d="M0 392 H1000 M0 428 H1000 M0 464 H1000 M0 392 L1000 500 M0 500 L1000 392" />
              <path className="crust" d="M-60 392 A 560 240 0 0 0 1060 392" />
            </svg>
          </div>
          <svg className="dh-beams" width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 1000 500" aria-hidden="true">
            {[
              [230, 180, 320, 120], [330, 200, 470, 90], [120, 250, 190, 200], [640, 230, 760, 150], [880, 210, 940, 180],
            ].map(([x1, y1, x2, y2], i) => (
              <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(120,230,225,0.45)" strokeWidth="1.4" />
            ))}
          </svg>
        </div>
        <div className="dh-satx dh-satx--1" aria-hidden="true"><SatelliteGlyph size={46} /></div>
        <div className="dh-satx dh-satx--2" aria-hidden="true"><SatelliteGlyph size={30} /></div>

        {/* orbit rings */}
        <div className="dh-orbit" aria-hidden="true">
          <div className="ring ring--a"><span className="satdot" /></div>
          <div className="ring ring--b"><span className="satdot" /></div>
          <div className="ring ring--c"><span className="satdot" /></div>
        </div>
        <div className="dh-radar" aria-hidden="true">
          <span className="pulse" /><span className="pulse pulse--2" /><span className="core" />
        </div>

        <div className="dh-body">
          <div className="dh-eyebrow"><span className="ldot" /> Live operations · satellite link nominal</div>
          <div>
            <h1 className="dh-title">
              {s.membership.primaryRole === "VIEWER" ? "View only" : "Command"}{" "}
              <span className="soft">operations</span>
            </h1>
            <p className="dh-sub">
              {s.org.name} · {s.membership.primaryRole.replace(/_/g, " ")} ·{" "}
              {stations.length} station{stations.length === 1 ? "" : "s"} · {expeditions.length} expedition{expeditions.length === 1 ? "" : "s"} on file.
            </p>
          </div>
          <div className="dh-chips">
            <Chip value={s.membership.primaryRole} tone="brand" />
            <span className="grow" />
            <Btn variant="primary" onClick={() => nav("/expeditions")}>New expedition <ArrowRight size={14} /></Btn>
            <Btn variant="ghost" onClick={() => nav("/field")}>Field monitor</Btn>
          </div>

          <div className="dh-tele">
            <div className="tile"><span className="ic"><Compass size={15} /></span><div><div className="k">Active expeditions</div><div className="v">{activeExps.length}</div></div></div>
            <div className="tile"><span className="ic"><Boxes size={15} /></span><div><div className="k">Shipments in transit</div><div className="v">{inTransit.length}</div></div></div>
            <div className="tile"><span className="ic"><HardHat size={15} /></span><div><div className="k">Personnel deployed</div><div className="v">{deployedPersonnel}</div></div></div>
            <div className="tile"><span className="ic"><Siren size={15} /></span><div><div className="k">Open incidents</div><div className={openIncidents.length ? "v danger" : "v ok"}>{openIncidents.length}</div></div></div>
            <div className="tile"><span className="ic"><AlertTriangle size={15} /></span><div><div className="k">Stock alerts</div><div className={lowStock.length ? "v warn" : "v ok"}>{lowStock.length}</div></div></div>
            <div className="tile"><span className="ic"><Fuel size={15} /></span><div><div className="k">Assets in maintenance</div><div className="v">{maint}</div></div></div>
          </div>
        </div>
      </section>

      {/* KPI cards */}
      <div className="stat-grid mb2">
        <StatCard label="Active expeditions" value={activeExps.length} note="ACTIVE / IN_TRANSIT / RECEIVING" icon={<Compass size={17} />} tone="brand" onClick={() => nav("/expeditions")} />
        <StatCard label="Personnel" value={personnel.filter((p) => ["ACTIVE", "DEPLOYED", "IN_TRANSIT"].includes(p.status as string)).length} note={`${personnel.length} in directory`} icon={<HardHat size={17} />} tone="accent" onClick={() => nav("/personnel")} />
        <StatCard label="Cargo shipments" value={shipments.length} note={`${inTransit.length} in transit`} icon={<Boxes size={17} />} tone="info" onClick={() => nav("/cargo")} />
        <StatCard label="Assets" value={assets.length} note={`${assets.filter((a) => a.status === "IN_MAINTENANCE").length} in maintenance`} icon={<Fuel size={17} />} tone="neutral" onClick={() => nav("/assets")} />
        <StatCard label="Inventory alerts" value={lowStock.length} note="low / out of stock" icon={<AlertTriangle size={17} />} tone={lowStock.length ? "warn" : "ok"} onClick={() => nav("/inventory")} />
        <StatCard label="Open incidents" value={openIncidents.length} note="OPEN / INVESTIGATING" icon={<Siren size={17} />} tone={openIncidents.length ? "danger" : "ok"} onClick={() => nav("/incidents")} />
        <StatCard label="Pending requests" value={pendingRequests.length} note="awaiting admin review" icon={<Users size={17} />} tone={pendingRequests.length && canReview ? "warn" : "neutral"} onClick={() => nav("/admin")} />
        <StatCard label="My active tasks" value={myOpenTasks.length} note="assigned to you" icon={<ClipboardList size={17} />} tone="brand" onClick={() => nav("/tasks")} />
      </div>

      {/* primary expedition lifecycle + right rail */}
      <div className="grid3" style={{ gridTemplateColumns: "minmax(0,1.7fr) minmax(0,1fr)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {primary ? (
            <div className="panel">
              <div className="panel-head">
                <Satellite size={16} />
                <div className="grow">
                  <b>{primary.expedition_code as string}</b> — {primary.name as string}
                </div>
                <Chip value={primary.status as string} />
              </div>
              <div style={{ padding: 14 }}>
                {(() => { const { done, total } = phaseDoneFor(primary.id as string); return (
                  <div className="flex aic gap12 mb1">
                    <div className="progress grow"><span style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></div>
                    <span className="small dim">{done}/{total} lifecycle phases complete</span>
                  </div>
                ); })()}
                <div className="flex wrap gap6">
                  {primaryPhases.slice(0, 13).map((p) => (
                    <span key={p.id as string} className="chip" title={p.phase as string}>
                      <span className={`dot ${chipCls(p.status as string).replace("chip", "").trim().replace("c-", "c-")}`} />
                      {String(p.phase).replace(/_/g, " ").toLowerCase()}
                    </span>
                  ))}
                </div>
                <div className="flex aic gap8 mt2 wrap">
                  <Btn variant="secondary" size="sm" onClick={() => nav("/expeditions")}>Open expedition <ArrowRight size={13} /></Btn>
                  <Btn variant="ghost" size="sm" onClick={() => nav("/field")}>Lifecycle monitor</Btn>
                </div>
              </div>
            </div>
          ) : (
            <EmptyState title="No active expedition" body="Create or advance an expedition to begin the operational lifecycle." />
          )}

          <div className="panel">
            <div className="panel-head">
              <Flag size={16} /> Open incidents
              <span className="grow" />
              <Chip value={String(openIncidents.length)} tone={openIncidents.length ? "danger" : "ok"} />
            </div>
            <div className="panel-body">
              {openIncidents.length === 0 ? (
                <EmptyState title="No open incidents" body="All clear across your stations and expeditions." />
              ) : (
                <table className="table">
                  <thead><tr><th>Incident</th><th>Severity</th><th>Station</th><th>Status</th></tr></thead>
                  <tbody>
                    {openIncidents.slice(0, 6).map((i) => (
                      <tr key={i.id as string} className="rowclick" onClick={() => nav("/incidents")}>
                        <td><b>{i.incident_number as string}</b><div className="small dim">{i.title as string}</div></td>
                        <td><Chip value={i.severity as string} /></td>
                        <td>{stationRef.label(i.station_id as string)}</td>
                        <td><Chip value={i.status as string} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="panel">
            <div className="panel-head"><Compass size={16} /> Expeditions</div>
            <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {expeditions.length === 0 && <EmptyState title="No expeditions yet" />}
              {expeditions.slice(0, 4).map((e) => (
                <div key={e.id as string} className="card" style={{ padding: 10, display: "flex", gap: 10, alignItems: "center", borderColor: "var(--line)" }} onClick={() => nav("/expeditions")}>
                  <div className="avatar">{String(e.expedition_code).slice(0, 2)}</div>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.expedition_code as string}</div>
                    <div className="small dim">{fmtDate(e.start_date as string)} → {fmtDate(e.end_date as string)}</div>
                  </div>
                  <Chip value={e.status as string} />
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><Boxes size={16} /> Shipments in transit</div>
            <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {inTransit.length === 0 && <EmptyState title="Nothing in transit" />}
              {inTransit.map((sh) => (
                <div key={sh.id as string} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div>
                    <div className="mono" style={{ fontWeight: 650 }}>{sh.tracking_number as string}</div>
                    <div className="small dim">{expRef.label(sh.expedition_id as string)} · {stationRef.label(sh.destination_station_id as string)}</div>
                  </div>
                  <Chip value={sh.status as string} />
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><AlertTriangle size={16} /> Inventory alerts</div>
            <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {lowStock.length === 0 && <EmptyState title="Stock levels nominal" />}
              {lowStock.map((i) => (
                <div key={i.id as string} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{i.name as string}</div>
                    <div className="small dim">{stationRef.label(i.station_id as string)} · {String(i.quantity)} {String(i.unit)}</div>
                  </div>
                  <Chip value={i.status as string} />
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><ClipboardList size={16} /> Your tasks</div>
            <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {myOpenTasks.length === 0 && <EmptyState title="Nothing assigned to you" />}
              {myOpenTasks.map((t) => (
                <div key={t.id as string} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{t.title as string}</div>
                    <div className="small dim">{relTime(t.due_date as string)} · {expRef.label(t.expedition_id as string)}</div>
                  </div>
                  <Chip value={t.status as string} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
