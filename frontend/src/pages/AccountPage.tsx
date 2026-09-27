import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BadgeCheck, KeyRound, MapPin, Radar, ShieldCheck, TriangleAlert } from "lucide-react";
import { useAuth } from "../lib/auth";
import { PageHeader, Chip, Btn, SearchBox } from "../components/ui";
import { useOrgRows, useDemoVersion } from "../lib/demo/store";
import { useStationLabels, useExpeditionLabels } from "../components/table";
import { PERMISSION_GROUPS, scopeLabel } from "../lib/rbac";
import { MEMBER_STATUSES, pretty } from "../lib/constants";

export default function AccountPage() {
  const auth = useAuth();
  const nav = useNavigate();
  useDemoVersion();
  const s = auth.session;
  const [q, setQ] = useState("");
  if (!s) return null;
  const m = s.membership;

  const stationRef = useStationLabels(s.org.id);
  const expRef = useExpeditionLabels(s.org.id);
  const memberships = useOrgRows("organization_memberships", s.org.id).filter(
    (x) => (x as { profile_id: string }).profile_id === s.user.id,
  ) as { id: string; status: string; role: string; primary_role_code: string; station_scope: string; expedition_scope: string }[];

  const grantedStations = m.stationScope === "RESTRICTED" ? m.stationGrants.map((g) => stationRef.label(g)) : [];
  const grantedExpeditions = m.expeditionScope === "RESTRICTED" ? m.expeditionGrants.map((g) => expRef.label(g)) : [];

  const filtered = useMemo(() => {
    const groupView: { resource: string; actions: string[]; granted: string[] }[] = [];
    for (const g of PERMISSION_GROUPS) {
      const granted = g.actions.filter((a) => m.permissions.includes(`${g.resource}.${a}`));
      const any = g.resource.toLowerCase().includes(q.toLowerCase()) || granted.some((x) => x.includes(q.toLowerCase()));
      if (q && !any) continue;
      groupView.push({ resource: g.resource, actions: g.actions, granted });
    }
    return groupView;
  }, [q, m.permissions]);

  const isActive = m.status === "ACTIVE";

  return (
    <div>
      <PageHeader
        title="My access & roles"
        sub="Your identity inside this organization — role, permissions, scopes and account status."
        actions={!isActive ? <Chip value={m.status} /> : <Chip value="ACTIVE" tone="ok" />}
      />

      {!isActive && (
        <div className="banner banner-warn mb2" style={{ justifyContent: "flex-start" }}>
          <TriangleAlert size={15} /> Your membership status is <b>&nbsp;{m.status}&nbsp;</b>. Active status is required to operate in the workspace.
        </div>
      )}

      <div className="grid3 mb2">
        <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="flex aic gap10">
            <div className="avatar avatar-lg">{s.user.fullName.split(" ").map((x) => x[0]).join("").slice(0, 2)}</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{s.user.fullName}</div>
              <div className="dim small mono">{s.user.email}</div>
            </div>
          </div>
          <dl className="kv">
            <dt>Organization</dt><dd>{s.org.name}</dd>
            <dt>Membership</dt><dd><Chip value={m.primaryRole} /></dd>
            <dt>Role kind</dt><dd className="flex aic gap6">{m.roleKind === "owner" ? <><BadgeCheck size={14} color="var(--ok)" /> owner</> : m.roleKind}</dd>
            <dt>Status</dt><dd><Chip value={m.status} /></dd>
          </dl>
        </div>

        <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="flex aic gap8" style={{ fontWeight: 700 }}>
            <MapPin size={15} color="var(--brand-2)" /> Station scope
          </div>
          <dl className="kv">
            <dt>Station scope</dt><dd>{scopeLabel(m.stationScope, grantedStations.length)}</dd>
            <dt>Expedition scope</dt><dd>{scopeLabel(m.expeditionScope, grantedExpeditions.length)}</dd>
          </dl>
          {m.stationScope === "RESTRICTED" && (
            <>
              <div className="small dim">Granted stations</div>
              <div className="flex wrap gap6">{grantedStations.length ? grantedStations.map((x) => <Chip key={x} value={x} />) : <span className="dim">none</span>}</div>
            </>
          )}
          {m.expeditionScope === "RESTRICTED" && (
            <>
              <div className="small dim">Granted expeditions</div>
              <div className="flex wrap gap6">{grantedExpeditions.length ? grantedExpeditions.map((x) => <Chip key={x} value={x} />) : <span className="dim">none</span>}</div>
            </>
          )}
          <div className="small dim">
            Scoping mirrors <code className="inline">security.station_scope_allows / expedition_scope_allows</code> in the database.
          </div>
        </div>

        <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="flex aic gap8" style={{ fontWeight: 700 }}>
            <ShieldCheck size={15} color="var(--accent-2)" /> Effective permissions
          </div>
          <div style={{ fontSize: 26, fontFamily: "var(--mono)", fontWeight: 750 }}>
            {m.permissions.length}
            <span className="dim small" style={{ fontWeight: 400 }}> of 57 catalog permissions</span>
          </div>
          <div className="small dim">
            {m.roleKind === "owner"
              ? "MAIN_ADMIN holds the full catalog (role='owner' wildcard, enforced by RLS)."
              : "Union of role_permissions + direct grants. The backend re-checks every call."}
          </div>
          <div className="small dim" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
            {memberships.map((mem) => (
              <Chip key={mem.id} value={mem.primary_role_code} />
            ))}
          </div>
        </div>
      </div>

      <div className="panel mb2">
        <div className="panel-head">
          <div className="flex aic gap8 grow"><Radar size={16} /> Permission catalog <span className="dim small">({m.permissions.length} granted of 57)</span></div>
          <SearchBox value={q} onChange={setQ} placeholder="Filter permissions…" />
        </div>
        <div style={{ padding: 14, maxHeight: 420, overflowY: "auto" }}>
          <div className="grid3">
            {filtered.map((g) => {
              const grantAll = g.granted.length === g.actions.length;
              return (
                <div key={g.resource} className="card card-pad" style={{ background: grantAll ? "var(--surface)" : undefined, borderColor: grantAll ? "var(--line-2)" : undefined }}>
                  <div className="flex aic jcsb mb1">
                    <span className="mono" style={{ fontWeight: 700 }}>{g.resource}</span>
                    <Chip tone={grantAll ? "ok" : g.granted.length ? "info" : "neutral"}>{grantAll ? "all" : `${g.granted.length}/${g.actions.length}`}</Chip>
                  </div>
                  <div className="flex wrap gap6">
                    {g.actions.map((a) => {
                      const on = m.permissions.includes(`${g.resource}.${a}`);
                      return (
                        <span key={a} className="chip" style={on ? { background: "var(--ok-bg)", color: "var(--ok)" } : { background: "var(--neutral-bg)", color: "var(--ink-3)" }}>
                          {on ? <BadgeCheck size={11} /> : <KeyRound size={11} />} {a}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="card card-pad">
        <div className="small upp mb1">Account states</div>
        <div className="flex wrap gap6">
          {MEMBER_STATUSES.map((st) => <Chip key={st} value={st} />)}
        </div>
        <div className="small dim mt1">
          {pretty("PENDING")} — waiting on admin approval · ACTIVE — full workspace · SUSPENDED — temporarily blocked ·
          REJECTED — access denied (audited) · DEACTIVATED — soft-removed, history retained.
        </div>
        <Btn variant="secondary" className="mt2" onClick={() => nav("/admin")}>Open Administration</Btn>
      </div>
    </div>
  );
}
