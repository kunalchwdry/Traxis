import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, AlertTriangle, ArrowRight, Bot, BrainCircuit, Check, Clock, Cpu,
  Gauge, ListChecks, Loader2, Plug, RefreshCw, Send,
  ShieldCheck, Sparkles, TriangleAlert,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { useOrgRows, useScopedRows, useDemoVersion } from "../lib/demo/store";
import { canAct } from "../lib/rbac";
import { Btn, Chip, Field, Modal, PageHeader, useToast } from "../components/ui";
import {
  computeTwin, sevTone, type Sev, type TwinInput, type TwinMember, type TwinReport,
} from "../lib/twin/engine";
import { askTwin, SUGGESTIONS } from "../lib/twin/ask";
import {
  askModel, defaultConfig, groqPreset, isRemote, testModel,
  twinSystemPrompt, useProviderConfig, GROQ_ENDPOINT, GROQ_MODELS,
  type ChatMessage, type TwinProviderConfig,
} from "../lib/twin/provider";
import { DEMO_USERS } from "../lib/demo/seed";
import type { RowLike } from "../lib/twin/types";
import "./TwinPage.css";

const LIVE_OPEN_INCIDENTS = ["OPEN", "INVESTIGATING", "MITIGATED"];

type TwMsg = { role: "user" | "twin"; text: string; source: "rules" | "model"; ts: number };

export default function TwinPage() {
  const auth = useAuth();
  const toast = useToast();
  useDemoVersion();
  const s = auth.session;

  /* stable data reads (mirrors the module pages; scoped rows respect grants) */
  const stations = useScopedRows("stations", s) as unknown as RowLike[];
  const expeditions = useScopedRows("expeditions", s) as unknown as RowLike[];
  const phases = useOrgRows("expedition_phases", s?.org.id ?? "") as unknown as RowLike[];
  const personnel = useScopedRows("personnel", s) as unknown as RowLike[];
  const deployments = useScopedRows("member_deployments", s) as unknown as RowLike[];
  const assets = useScopedRows("assets", s) as unknown as RowLike[];
  const inventory = useScopedRows("inventory_items", s) as unknown as RowLike[];
  const incidents = useScopedRows("incidents", s) as unknown as RowLike[];
  const tasks = useScopedRows("tasks", s) as unknown as RowLike[];
  const shipments = useScopedRows("cargo_shipments", s) as unknown as RowLike[];
  const reqRows = useOrgRows("access_requests", s?.org.id ?? "") as unknown as RowLike[];
  const invRows = useOrgRows("invitations", s?.org.id ?? "") as unknown as RowLike[];
  const memRows = useOrgRows("organization_memberships", s?.org.id ?? "") as unknown as RowLike[];

  const [filter, setFilter] = useState<"all" | Sev>("all");
  const [nonce, setNonce] = useState(0);
  const [cfg, setCfg] = useProviderConfig();
  const [cfgOpen, setCfgOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState<TwinProviderConfig | null>(null);
  const [test, setTest] = useState<{ busy: boolean; ok: boolean; msg: string } | null>(null);
  const openConnector = () => { setCfgDraft({ ...cfg }); setTest(null); setCfgOpen(true); };

  const report = useMemo<TwinReport | null>(() => {
    if (!s) return null;
    const perm = (p: string) => canAct(s, p);

    const stn = new Map<string, string>();
    for (const x of stations) stn.set(String(x.id ?? ""), String(x.name ?? x.code ?? "Station"));
    const exp = new Map<string, string>();
    for (const x of expeditions) exp.set(String(x.id ?? ""), String(x.expedition_code ?? x.name ?? "Expedition"));
    const per = new Map<string, string>();
    for (const x of personnel) per.set(String(x.id ?? ""), String(x.full_name ?? x.personnel_code ?? "Member"));

    const nameOfProfile = (pid: string): string => {
      const u = DEMO_USERS.find((x) => x.id === pid);
      if (u) return u.fullName;
      for (const p of personnel) if (String(p.user_id) === pid) return String(p.full_name ?? pid);
      return pid;
    };

    const members: TwinMember[] = perm("users.read")
      ? memRows.map((m) => ({
          id: String(m.id ?? ""),
          name: nameOfProfile(String(m.profile_id ?? "")),
          email: DEMO_USERS.find((u) => u.id === m.profile_id)?.email ?? "",
          roleKind: String(m.role ?? "member"),
          primaryRole: String(m.primary_role_code ?? "VIEWER"),
          status: String(m.status ?? "ACTIVE"),
        }))
      : [];

    const input: TwinInput = {
      orgId: s.org.id,
      orgName: s.org.name,
      now: Date.now(),
      stations: perm("stations.read") ? stations : [],
      expeditions: perm("expeditions.read") ? expeditions : [],
      phases: perm("expeditions.read") ? phases : [],
      personnel: perm("personnel.read") ? personnel : [],
      deployments: perm("personnel.read") ? deployments : [],
      assets: perm("assets.read") ? assets : [],
      inventory: perm("inventory.read") ? inventory : [],
      incidents: perm("incidents.read") ? incidents : [],
      tasks: perm("tasks.read") ? tasks : [],
      shipments: perm("cargo.read") ? shipments : [],
      requests: perm("access_requests.read") ? reqRows : [],
      invitations: perm("invitations.read") ? invRows : [],
      members,
      refs: {
        station: (id) => (id && stn.get(id)) || "Unnamed station",
        expedition: (id) => (id && exp.get(id)) || "Unnamed expedition",
        personnel: (id) => (id && per.get(id)) || "Unassigned",
      },
    };
    return computeTwin(input);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, stations, expeditions, phases, personnel, deployments, assets, inventory, incidents, tasks, shipments, reqRows, invRows, memRows, nonce]);

  /* ---------- derived UI numbers ---------- */
  const openIncidents = useMemo(
    () => incidents.filter((i) => LIVE_OPEN_INCIDENTS.includes(String(i.status ?? ""))).length,
    [incidents],
  );
  const activeExps = useMemo(
    () => expeditions.filter((e) => ["ACTIVE", "IN_TRANSIT", "RECEIVING"].includes(String(e.status ?? ""))).length,
    [expeditions],
  );

  const groups = report?.groups ?? [];
  const blockers = (report?.counts.blocker ?? 0) + (report?.counts.warning ?? 0);
  const visible = filter === "all" ? report?.findings ?? [] : report?.findings.filter((x) => x.sev === filter) ?? [];

  /* ---------- chat ---------- */
  const [msgs, setMsgs] = useState<TwMsg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, busy]);

  const modelOn = isRemote(cfg);
  const providerLabel =
    modelOn ? (cfg.provider === "groq" ? "Groq · " + cfg.model.split("/").pop() : "Model · " + cfg.model.split("/").pop())
      : cfg.provider !== "local" ? "Model — key missing"
        : "Local rules engine";
  const providerTone = modelOn ? "accent" : cfg.provider !== "local" ? "warn" : "info";

  const send = async (raw?: string) => {
    const q = (raw ?? draft).trim();
    if (!q || busy || !report) return;
    setDraft("");
    setMsgs((m) => [...m, { role: "user", text: q, source: "rules", ts: Date.now() }]);
    setBusy(true);

    const localAnswer = () => {
      // small think-time so the twin feels like it is reasoning
      setTimeout(() => {
        setMsgs((m) => [...m, { role: "twin", text: askTwin(q, report), source: "rules", ts: Date.now() }]);
        setBusy(false);
      }, 420);
    };

    if (!modelOn || !cfg.apiKey.trim()) return localAnswer();

    const history: ChatMessage[] = msgs
      .filter((m) => m.role === "user" || (m.role === "twin" && m.source === "model"))
      .slice(-9)
      .map((m) => ({ role: m.role === "user" ? ("user" as const) : ("assistant" as const), content: m.text }));
    history.push({ role: "user", content: q });
    const system = twinSystemPrompt(contextText(report));
    const res = await askModel(cfg, system, history);
    if (res.ok) {
      setMsgs((m) => [...m, { role: "twin", text: res.text, source: "model", ts: Date.now() }]);
      setBusy(false);
    } else {
      setMsgs((m) => [...m, { role: "twin", text: res.error, source: "rules", ts: Date.now() }]);
      setBusy(false);
    }
  };

  if (!s) return null;

  /* ---------- render ---------- */
  return (
    <div>
      <PageHeader
        title={<span className="flex aic gap8"><BrainCircuit size={20} style={{ color: "var(--accent)" }} /> Digital twin</span>}
        sub={`Readiness advisor for ${s.org.name} — what your operation requires, computed from the records you can see.`}
        actions={
          <>
            <Btn variant="ghost" size="sm" onClick={() => setNonce((v) => v + 1)} title="Re-run the analysis over current data">
              <RefreshCw size={14} /> Re-scan
            </Btn>
            <Btn variant="ghost" size="sm" onClick={openConnector} title="AI model connector">
              <Plug size={14} /> Connect model
            </Btn>
          </>
        }
      />

      {report ? (
        <>
          {/* ============ twin core ============ */}
          <section className="tw-hero">
            <div className="tw-core" aria-hidden="true">
              <div className="tw-core-glow" />
              <svg className="tw-ring" viewBox="0 0 120 120">
                <circle className="tw-ring-bg" cx="60" cy="60" r="52" />
                <circle
                  className="tw-ring-fg"
                  cx="60" cy="60" r="52"
                  strokeDasharray={326.73}
                  strokeDashoffset={326.73 * (1 - report.score / 100)}
                />
              </svg>
              <div className="tw-core-txt">
                <div className="tw-score">{report.score}</div>
                <div className="tw-of">/ 100</div>
              </div>
              <div className="tw-band"><span className="tw-pulse" />{report.band.replace(/_/g, " ")}</div>
            </div>

            <div className="tw-brief grow">
              <div className="flex aic wrap gap8 mb1">
                <Chip value={`${report.counts.blocker} blocker${report.counts.blocker === 1 ? "" : "s"}`} tone={report.counts.blocker ? "danger" : "ok"} />
                <Chip value={`${report.counts.warning} warning${report.counts.warning === 1 ? "" : "s"}`} tone={report.counts.warning ? "warn" : "ok"} />
                <Chip value={`${report.counts.notice} notice${report.counts.notice === 1 ? "" : "s"}`} tone={report.counts.notice ? "info" : "ok"} />
                <span className="grow" />
                <span className="small dim mono flex aic gap6"><Clock size={12} /> analysed {new Date(report.at).toLocaleTimeString()}</span>
              </div>
              <p className="tw-summary">{report.summary}</p>

              <div className="tw-tiles">
                <Tile label="Active expeditions" value={activeExps} to="/expeditions" />
                <Tile label="Open incidents" value={openIncidents} to="/incidents" tone={openIncidents ? "danger" : "ok"} />
                <Tile label="Stock alerts" value={countIn(report, "stock", ["blocker", "warning"])} to="/inventory" />
                <Tile label="Maintenance flags" value={countIn(report, "assets", ["blocker", "warning", "notice"])} to="/assets" />
                <Tile label="Certifications watch" value={countIn(report, "personnel", ["warning", "notice"])} to="/personnel" />
                <Tile label="Pending decisions" value={countIn(report, "people", ["notice", "warning"])} to="/admin" />
              </div>

              {report.okSignals.length > 0 && (
                <div className="tw-ok flex wrap gap6 mt2">
                  <span className="small dim flex aic gap6" style={{ textTransform: "uppercase", letterSpacing: ".05em", fontSize: 10.5 }}><ShieldCheck size={13} style={{ color: "var(--ok)" }} /> Nominal signals</span>
                  {report.okSignals.slice(0, 4).map((o) => (
                    <span key={o} className="tw-ok-chip"><Check size={11} style={{ color: "var(--ok)" }} /> {o}</span>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* ============ findings + assistant ============ */}
          <div className="tw-grid mt2">
            <div className="panel tw-find-panel">
              <div className="panel-head">
                <ListChecks size={16} /> Findings &amp; requirements
                <span className="grow" />
                <div className="tw-filters" role="group" aria-label="Filter findings">
                  {([["all", `All ${report.findings.length}`], ["blocker", `${report.counts.blocker} blockers`], ["warning", `${report.counts.warning} warnings`], ["notice", `${report.counts.notice} notices`]] as const).map(([k, label]) => (
                    <button key={k} className={`tw-flt ${filter === k ? "on" : ""}`} onClick={() => setFilter(k)}>{label}</button>
                  ))}
                </div>
              </div>

              {visible.length === 0 ? (
                <div className="panel-body">
                  <div className="state-wrap">
                    <ShieldCheck size={26} style={{ color: "var(--ok)" }} />
                    <b>No {filter} items on the data you can see.</b>
                    <p className="small dim">Re-scan after records change, or widen your role/scope for a fuller view.</p>
                  </div>
                </div>
              ) : (
                <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                  {groups
                    .map((g) => ({ ...g, findings: g.findings.filter((f) => filter === "all" || f.sev === filter) }))
                    .filter((g) => g.findings.length > 0)
                    .map((g) => (
                      <div key={g.cat} className="tw-group">
                        <div className="tw-group-h">
                          <Gauge size={13} /> {g.label}
                          <span className="grow" />
                          <span className="small dim">{g.findings.length} item{g.findings.length === 1 ? "" : "s"}</span>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {g.findings.map((f) => (
                            <FindingRow key={f.id} f={f} />
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* ============ assistant ============ */}
            <aside className="panel tw-chat">
              <div className="panel-head" style={{ flexWrap: "wrap" }}>
                <Bot size={16} style={{ color: "var(--accent)" }} /> Ask the twin
                <span className="grow" />
                <Chip value={providerLabel} tone={providerTone} />
                <Btn variant="ghost" size="sm" onClick={openConnector} title="Configure AI model connector"><Plug size={13} /> Connect</Btn>
              </div>

              {msgs.length === 0 ? (
                <div className="tw-intro">
                  <Sparkles size={18} style={{ color: "var(--accent)" }} />
                  <p>Ask anything about {s.org.name} — stock, maintenance, incidents, certifications, shipments, expeditions or people. It answers instantly from the local engine, no internet required.</p>
                </div>
              ) : (
                <div className="tw-msgs" ref={scrollRef}>
                  {msgs.map((m, i) => (
                    <div key={i} className={`tw-msg tw-msg--${m.role}`}>
                      <div className="tw-msg-bubble">
                        <div className="tw-msg-txt">{m.text}</div>
                        <div className="tw-msg-meta">
                          {m.source === "model" ? <><Sparkles size={11} /> model</> : m.role === "user" ? "you" : <><Cpu size={11} /> rules engine</>}
                        </div>
                      </div>
                    </div>
                  ))}
                  {busy && (
                    <div className="tw-msg tw-msg--twin">
                      <div className="tw-msg-bubble tw-typing"><Loader2 size={13} className="spin" /> reasoning over records…</div>
                    </div>
                  )}
                </div>
              )}

              <div className="tw-suggests">
                {SUGGESTIONS.slice(0, 4).map((sug) => (
                  <button key={sug} onClick={() => send(sug)} disabled={busy}>{sug}</button>
                ))}
              </div>

              <div className="tw-input">
                <input
                  className="input"
                  placeholder="Ask the twin… (e.g. what do I need today?)"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                  disabled={busy}
                  aria-label="Ask the digital twin"
                />
                <Btn variant="primary" onClick={() => send()} disabled={busy || !draft.trim()} title="Ask"><Send size={15} /></Btn>
              </div>
            </aside>
          </div>
        </>
      ) : (
        <div className="panel"><div className="state-wrap"><Loader2 className="spin" size={22} /> Building the twin…</div></div>
      )}

      {/* ============ model connector modal ============ */}
      {cfgOpen && cfgDraft && (
        <Modal
          open
          wide
          title="Connect an AI model"
          onClose={() => setCfgOpen(false)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => { setCfg(defaultConfig()); setCfgDraft(defaultConfig()); setTest(null); toast.push("ok", "Twin is back on the local rules engine — no network needed."); }}>
                Reset to local
              </Btn>
              <span className="grow" />
              <Btn onClick={() => setCfgOpen(false)}>Cancel</Btn>
              <Btn variant="primary" onClick={() => {
                const next: TwinProviderConfig =
                  cfgDraft.provider === "groq"
                    ? groqPreset(cfgDraft.apiKey.trim())
                    : cfgDraft.provider === "custom"
                      ? { provider: "custom", endpoint: cfgDraft.endpoint.trim(), model: cfgDraft.model.trim(), apiKey: cfgDraft.apiKey.trim() }
                      : defaultConfig();
                setCfg(next);
                setCfgOpen(false);
                toast.push("ok", next.provider === "local"
                  ? "Twin runs on the local rules engine — no network needed."
                  : `${next.provider === "groq" ? "Groq" : "Custom model"} connected — new chat replies use ${next.model}.`);
              }}><Plug size={14} /> Connect model</Btn>
            </>
          }
        >
          <div className="banner banner-info mb2" style={{ alignItems: "flex-start" }}>
            <Sparkles size={15} style={{ marginTop: 2, color: "var(--accent)" }} />
            <div>
              The twin always works with its <b>local rules engine</b> — and can now answer with a real LLM. <b>Groq</b> is built in and
              callable straight from the browser (its API allows CORS): pick <b>Groq</b>, paste a <span className="mono">gsk_…</span> key,
              choose a model and press <b>Test connection</b>. Custom OpenAI-compatible endpoints work too — if a vendor blocks browser
              CORS, point it at a TRAXIS backend relay. The key is kept in this browser only, never bundled or committed.
            </div>
          </div>

          <div className="flex aic gap8 mb2 wrap" role="group" aria-label="Model provider">
            {([
              { id: "local", label: "Local rules engine", hint: "offline, always works" },
              { id: "groq", label: "Groq", hint: "built-in, browser-safe" },
              { id: "custom", label: "Custom endpoint", hint: "OpenAI-compatible" },
            ] as const).map((o) => (
              <button key={o.id} type="button"
                className={`tw-flt ${cfgDraft.provider === o.id ? "on" : ""}`}
                onClick={() => {
                  setTest(null);
                  setCfgDraft((prev) =>
                    o.id === "local" ? defaultConfig()
                      : o.id === "groq" ? groqPreset(prev?.apiKey ?? "")
                        : { provider: "custom", endpoint: prev && !prev.endpoint.includes("groq.com") ? prev.endpoint : "", model: prev?.model ?? "", apiKey: prev?.apiKey ?? "" });
                }}>
                {o.label} <span className="small dim" style={{ fontWeight: 400 }}>— {o.hint}</span>
              </button>
            ))}
          </div>

          {cfgDraft.provider === "local" ? (
            <div className="state-wrap" style={{ padding: "12px 0" }}>
              <Cpu size={22} style={{ color: "var(--info)" }} />
              <b>Local rules engine active</b>
              <p className="small dim">No keys, no network — the twin answers from the organization records. Switch to <b>Groq</b> to add a reasoning model on top.</p>
            </div>
          ) : (
            <div className="grid2">
              {cfgDraft.provider === "groq" ? (
                <>
                  <Field label="Provider" hint="OpenAI-compatible · CORS allowed">
                    <div className="flex aic gap8" style={{ paddingTop: 4 }}>
                      <Chip value="Groq · api.groq.com" tone="accent" />
                    </div>
                  </Field>
                  <Field label="Model">
                    <select className="select" value={cfgDraft.model} onChange={(e) => setCfgDraft({ ...cfgDraft, model: e.target.value })}>
                      {GROQ_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </Field>
                </>
              ) : (
                <>
                  <Field label="Endpoint URL" hint="POST /chat/completions (or relay)">
                    <input className="input mono" placeholder="https://api.example.com/v1/chat/completions" value={cfgDraft.endpoint}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, endpoint: e.target.value })} />
                  </Field>
                  <Field label="Model id">
                    <input className="input mono" placeholder="e.g. gpt-4o-mini" value={cfgDraft.model}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, model: e.target.value })} />
                  </Field>
                </>
              )}
              <Field label="API key" hint="stored in this browser only">
                <input className="input mono" type="password" placeholder={cfgDraft.provider === "groq" ? "gsk_…" : "sk-…"} value={cfgDraft.apiKey}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, apiKey: e.target.value })} />
              </Field>
              <Field label="Connection">
                <div className="flex aic gap8 wrap" style={{ paddingTop: 4 }}>
                  <Btn size="sm" variant="secondary" disabled={test?.busy} onClick={async () => {
                    setTest({ busy: true, ok: false, msg: "" });
                    const probe: TwinProviderConfig = {
                      provider: cfgDraft.provider,
                      endpoint: cfgDraft.provider === "groq" ? GROQ_ENDPOINT : cfgDraft.endpoint.trim(),
                      model: cfgDraft.model.trim(),
                      apiKey: cfgDraft.apiKey.trim(),
                    };
                    const r = await testModel(probe);
                    setTest({ busy: false, ok: r.ok, msg: r.ok ? r.text : r.error });
                  }}>
                    {test?.busy ? <Loader2 size={13} className="spin" /> : <Activity size={13} />} Test connection
                  </Btn>
                  {test && !test.busy && (
                    <span className="small flex aic gap6" style={{ color: test.ok ? "var(--ok)" : "var(--danger)", maxWidth: 300 }}>
                      {test.ok ? <Check size={12} /> : <TriangleAlert size={12} />} {test.msg.slice(0, 220)}
                    </span>
                  )}
                </div>
              </Field>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

/* ================= small pieces ================= */

function Tile({ label, value, to, tone }: { label: string; value: number; to: string; tone?: "ok" | "danger" | "warn" }) {
  return (
    <Link to={to} className="tw-tile" style={value ? undefined : undefined}>
      <div className="tw-tile-label">{label}</div>
      <div className="tw-tile-value" style={tone ? { color: `var(--${tone})` } : undefined}>{value}</div>
    </Link>
  );
}

function countIn(report: TwinReport, cat: string, sevs: Sev[]): number {
  let c = 0;
  for (const g of report.groups) if (g.cat === cat) for (const f of g.findings) if (sevs.includes(f.sev)) c++;
  return c;
}

function FindingRow({ f }: { f: { cat: string; sev: Sev; title: string; what: string; need: string; owner: string; link?: string } }) {
  const Icon = f.sev === "blocker" ? TriangleAlert : f.sev === "warning" ? AlertTriangle : Activity;
  return (
    <div className={`tw-f tw-f--${f.sev}`}>
      <div className="tw-f-icon"><Icon size={16} /></div>
      <div className="tw-f-body">
        <div className="flex aic gap8 wrap">
          <b className="tw-f-title">{f.title}</b>
          <span className="grow" />
          <Chip value={f.sev} tone={sevTone(f.sev)} />
          <Chip value={f.owner} tone="neutral" />
        </div>
        {f.what && <div className="tw-f-what">{f.what}</div>}
        <div className="tw-f-need"><span>Requirement</span> {f.need}</div>
      </div>
      {f.link && (
        <Link className="btn btn-sm btn-ghost tw-f-open" to={f.link} title={`Open ${f.link}`}>Open <ArrowRight size={12} /></Link>
      )}
    </div>
  );
}

function contextText(r: TwinReport): string {
  const lines = [
    `Organization: ${r.org}`,
    `Readiness: ${r.score}/100 (${r.band}).`,
    `Counts: ${r.counts.blocker} blockers, ${r.counts.warning} warnings, ${r.counts.notice} notices.`,
    r.summary,
  ];
  for (const f of r.findings.slice(0, 14)) lines.push(`[${f.sev.toUpperCase()}][${f.cat}] ${f.title} — ${f.need}`);
  return lines.join("\n");
}
