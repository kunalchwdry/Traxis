import React from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock, XCircle } from "lucide-react";
import { useAuth } from "../lib/auth";
import { Btn, Chip, useToast } from "../components/ui";
import { demoStore } from "../lib/demo/store";
import { fmtDate } from "../lib/constants";
import { useDemoVersion } from "../lib/demo/store";

export default function PendingPage() {
  const auth = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  useDemoVersion();

  const p = auth.pendingRequest;
  const me = auth.userOnly;
  if (!p && !me) { nav("/auth"); return null; }

  const request = p ? demoStore.list("access_requests").find((r) => (r as { id: string }).id === p.requestId) : undefined;
  const r = request as Record<string, unknown> | undefined;
  const orgId = r?.organization_id as string | undefined;
  const org = orgId ? (demoStore.list("organizations").find((o) => (o as { id: string }).id === orgId) as { name: string } | undefined) : undefined;
  const status = (r?.status as string) ?? "PENDING";

  const station = r?.suggested_station_id
    ? (demoStore.list("stations").find((s) => (s as { id: string }).id === r.suggested_station_id) as { name: string; code: string } | undefined)
    : undefined;
  const expedition = r?.suggested_expedition_id
    ? (demoStore.list("expeditions").find((x) => (x as { id: string }).id === r.suggested_expedition_id) as { expedition_code: string } | undefined)
    : undefined;

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--bg)" }}>
      <div style={{ width: "100%", maxWidth: 560 }}>
        <div className="flex aic gap12" style={{ marginBottom: 16 }}>
          <div className="brand-mark">
            <img className="traxis-logo-img" src="/traxis-logo.png" alt="TRAXIS logo" />
          </div>
          <div>
            <div style={{ fontWeight: 800, letterSpacing: ".14em" }}>TRAXIS</div>
            <div className="dim small">ONE EXPEDITION. ONE OPERATIONAL SYSTEM.</div>
          </div>
        </div>

        <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="flex aic gap10">
            {status === "APPROVED" ? <CheckCircle2 color="var(--ok)" size={26} /> : status === "REJECTED" ? <XCircle color="var(--danger)" size={26} /> : <Clock color="var(--warn)" size={26} />}
            <div>
              <h2 style={{ fontSize: 18 }}>
                {status === "APPROVED" && "Access granted"}
                {status === "REJECTED" && "Access request denied"}
                {status === "PENDING" && "Your request is pending review"}
                {status === "CANCELLED" && "Request cancelled"}
              </h2>
              <div className="dim small">{me?.email}</div>
            </div>
          </div>

          {org && (
            <div className="grid2">
              <div>
                <div className="upp dim">Organization</div>
                <div style={{ fontWeight: 600 }}>{org.name}</div>
              </div>
              <div>
                <div className="upp dim">Status</div>
                <div><Chip value={status} /></div>
              </div>
            </div>
          )}

          {r && (
            <>
              <hr className="soft" style={{ margin: "2px 0" }} />
              <dl className="kv">
                <dt>Requested role</dt><dd>{(r.suggested_role_label as string) || (r.suggested_role_code as string) || "—"}</dd>
                <dt>Responsibilities</dt><dd>{(r.responsibilities as string) || "—"}</dd>
                <dt>Suggested station</dt><dd>{station ? `${station.name} (${station.code})` : "Any"}</dd>
                <dt>Suggested expedition</dt><dd>{expedition?.expedition_code ?? "Any"}</dd>
                <dt>Submitted</dt><dd>{fmtDate(r.created_at as string)}</dd>
                {r.decision_notes ? <><dt>Admin note</dt><dd>{String(r.decision_notes)}</dd></> : null}
              </dl>
            </>
          )}

          {status === "PENDING" && (
            <div className="banner banner-warn" style={{ alignItems: "flex-start" }}>
              <Clock size={15} style={{ marginTop: 2, flexShrink: 0 }} />
              <div>
                <b>You do not have organization access yet.</b> An administrator must review and approve this
                request before you can enter the workspace. The system retains an audit record of this decision.
              </div>
            </div>
          )}

          {status === "REJECTED" && (
            <div className="banner banner-warn" style={{ alignItems: "flex-start" }}>
              <XCircle size={15} style={{ marginTop: 2, flexShrink: 0 }} />
              <div>This access request was denied. Contact the organization administrator if you believe this was in error.</div>
            </div>
          )}

          <div className="flex aic jcsb wrap gap8" style={{ marginTop: 4 }}>
            <Btn variant="ghost" onClick={() => { auth.signOut(); nav("/auth"); }}>
              Sign out
            </Btn>
            {status === "PENDING" && (
              <Btn variant="primary" onClick={() => {
                auth.signOut();
                toast.push("info", "Sign in as the MAIN_ADMIN demo account to review the access-request queue (Administration → Access Requests).");
                nav("/auth");
              }}>
                <ArrowRight size={15} /> Continue to demo admin review
              </Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
