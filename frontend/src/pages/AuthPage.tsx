import { useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import {
  ArrowRight, Building2, Check, CircleAlert, Eye, EyeOff, KeyRound,
  ShieldCheck, Truck,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { useToast } from "../components/ui";
import { demoStore } from "../lib/demo/store";
import { DEMO_USERS } from "../lib/demo/seed";
import { probeAdminEmail, normalizeEmail, JOIN_MESSAGES, type AdminProbe } from "../lib/adminResolver";
import "./AuthPage.css";

/* ------------------------------------------------------------------ *
 * Decorative logistics scene — trucks, AGV robot, parcels, warehouse,
 * GPS route network. Pure SVG/CSS; hidden on mobile; reduced-motion safe.
 * ------------------------------------------------------------------ */

const ROUTE_MAIN =
  "M40 600 C120 560 200 470 300 360 S520 180 600 140 S860 380 930 420";
const ROUTE_FEED =
  "M600 140 C560 260 480 380 300 360 M300 360 C460 430 760 560 930 420";

function TruckShape({ w = 150 }: { w?: number }) {
  return (
    <svg width={w} height={w * 0.36} viewBox="0 0 150 54" aria-hidden="true">
      {/* trailer */}
      <rect x="3" y="9" width="90" height="28" rx="4" fill="#123046" stroke="rgba(140,215,255,0.5)" strokeWidth="1.2" />
      <rect x="3" y="17" width="90" height="2" fill="rgba(140,215,255,0.28)" />
      <rect x="3" y="23" width="90" height="2" fill="rgba(140,215,255,0.2)" />
      <rect x="30" y="13" width="10" height="20" fill="rgba(38,224,200,0.28)" />
      {/* cab */}
      <path d="M98 20 a9 9 0 0 1 9-9 h16 a9 9 0 0 1 9 9 v17 h-34 z" fill="#1c4563" stroke="rgba(170,220,255,0.6)" strokeWidth="1.2" />
      <path d="M112 14 l10 8 v9 h-12 z" fill="rgba(160,220,255,0.4)" />
      <rect x="96" y="22" width="34" height="2.4" fill="rgba(38,224,200,0.4)" />
      {/* wheels */}
      {[26, 48, 106, 128].map((cx) => (
        <circle key={cx} cx={cx} cy="46" r="6.4" fill="#050e18" stroke="rgba(200,235,255,0.5)" strokeWidth="1.2" />
      ))}
      <circle cx="26" cy="46" r="2.2" fill="#7fd0ff" /><circle cx="48" cy="46" r="2.2" fill="#7fd0ff" />
      <circle cx="106" cy="46" r="2.2" fill="#7fd0ff" /><circle cx="128" cy="46" r="2.2" fill="#7fd0ff" />
    </svg>
  );
}

function RobotShape() {
  return (
    <svg width="92" height="46" viewBox="0 0 92 46" aria-hidden="true">
      {/* AGV chassis */}
      <rect x="6" y="16" width="62" height="18" rx="8" fill="#0d2440" stroke="rgba(120,200,255,0.45)" strokeWidth="1.2" />
      <rect x="9" y="18" width="40" height="3" rx="1.5" fill="rgba(38,224,200,0.5)" />
      <circle cx="14" cy="22.5" r="1.8" fill="#58f0d8" className="agv-eye" />
      <circle cx="20" cy="22.5" r="1.8" fill="#58f0d8" className="agv-eye" />
      {/* parcel carried */}
      <rect x="34" y="2" width="24" height="16" rx="3" fill="#e08a3c" stroke="rgba(255,210,150,0.6)" />
      <rect x="34" y="8.5" width="24" height="2" fill="rgba(255,235,200,0.6)" />
      {/* side rollers */}
      {[16, 58].map((cx) => (
        <circle key={cx} cx={cx} cy="42" r="3.4" fill="#050e18" stroke="rgba(200,235,255,0.45)" />
      ))}
      {/* status light */}
      <circle cx="68" cy="20" r="2.6" fill="#7dffd8" className="agv-blink" />
    </svg>
  );
}

function WarehouseShape() {
  return (
    <svg viewBox="0 0 1200 300" preserveAspectRatio="none" aria-hidden="true">
      {/* shipping containers */}
      <rect x="760" y="150" width="150" height="60" rx="3" fill="rgba(30,80,120,0.5)" stroke="rgba(150,215,255,0.22)" />
      <rect x="920" y="150" width="150" height="60" rx="3" fill="rgba(22,60,96,0.55)" stroke="rgba(150,215,255,0.2)" />
      <rect x="820" y="210" width="150" height="60" rx="3" fill="rgba(38,96,140,0.42)" stroke="rgba(150,215,255,0.22)" />
      <rect x="990" y="210" width="120" height="60" rx="3" fill="rgba(20,52,86,0.5)" stroke="rgba(150,215,255,0.2)" />
      {/* racking */}
      <g stroke="rgba(120,190,235,0.22)" strokeWidth="2.4">
        <path d="M470 60 H700 V300 M470 60 V300 M700 60 V300" fill="none" />
        <path d="M470 130 H700 M470 200 H700 M470 270 H700 M545 60 V300 M620 60 V300" strokeWidth="1.2" />
      </g>
      <g stroke="rgba(120,190,235,0.14)" strokeWidth="2">
        <path d="M60 160 H260 V300 M60 160 V300 M260 160 V300" fill="none" />
        <path d="M60 230 H260 M60 270 H260 M130 160 V300 M200 160 V300" strokeWidth="1" />
      </g>
      {/* dock doors */}
      <g fill="rgba(10,26,44,0.9)" stroke="rgba(150,215,255,0.2)">
        {[90, 190, 300, 410].map((x) => <rect key={x} x={x} y={214} width="64" height="86" rx="4" />)}
      </g>
      {/* ground band */}
      <rect x="0" y="252" width="1200" height="48" fill="rgba(6,16,28,0.55)" />
    </svg>
  );
}

function RouteNetwork() {
  const traveler: CSSProperties = {
    offsetPath: `path('${ROUTE_MAIN}')`,
    offsetDistance: "0%",
    animation: "axAlong 14s linear infinite",
  } as unknown as CSSProperties;
  const travelerB: CSSProperties = {
    offsetPath: `path('${ROUTE_MAIN}')`,
    offsetDistance: "0%",
    animation: "axAlong 14s linear -7s infinite",
  } as unknown as CSSProperties;
  return (
    <svg viewBox="0 0 1000 700" preserveAspectRatio="none" className="ax-routes"
      style={{ left: "50%", top: "40%", width: "49%", height: "52%" }} aria-hidden="true">
      <path d={ROUTE_MAIN} className="ax-flow" vectorEffect="non-scaling-stroke" stroke="rgba(80,205,240,0.5)" strokeWidth="2" />
      <path d={ROUTE_FEED} vectorEffect="non-scaling-stroke" stroke="rgba(80,205,240,0.22)" strokeWidth="1.4" fill="none" strokeDasharray="2 8" className="ax-flow" style={{ animationDuration: "8s" }} />
      {/* nodes */}
      {[{ x: 40, y: 600, c: "#a7f2e6" }, { x: 300, y: 360, c: "#9fd0f7" }, { x: 600, y: 140, c: "#ffe1a1" }, { x: 930, y: 420, c: "#a7f2e6" }].map((n) => (
        <g key={n.x} className="ax-node">
          <circle cx={n.x} cy={n.y} r="13" fill="none" stroke={n.c} strokeWidth="1" vectorEffect="non-scaling-stroke" className="ax-pulse" />
          <circle cx={n.x} cy={n.y} r="4.5" fill={n.c} />
          <circle cx={n.x} cy={n.y} r="8" fill="none" stroke={n.c} strokeWidth="1.5" vectorEffect="non-scaling-stroke" opacity="0.55" />
        </g>
      ))}
      <text x="40" y="648" textAnchor="middle" className="ax-plabel">WAREHOUSE</text>
      <text x="300" y="322" textAnchor="middle" className="ax-plabel">HUB</text>
      <text x="600" y="100" textAnchor="middle" className="ax-plabel">DISTRIBUTION CENTER</text>
      <text x="930" y="470" textAnchor="middle" className="ax-plabel">DELIVERY</text>
      <text x="40" y="680" textAnchor="start" className="ax-plabel ax-plabel--dim" style={{ fontSize: 13 }}>SUPPLY-CHAIN NETWORK</text>
      {/* traveling packets along the route */}
      <circle cx="0" cy="0" r="5" fill="#eafff9" className="ax-traveler" style={traveler} />
      <circle cx="0" cy="0" r="4" fill="#ffe1a1" className="ax-traveler" style={travelerB} />
    </svg>
  );
}

/* ------------------------------------------------------------------ * shared form atoms ---------------------------------------------------------------- */

function FieldErr({ id, msg }: { id?: string; msg?: string }) {
  if (!msg) return null;
  return (
    <div className="ax-err-msg" role="alert" id={id}>
      <CircleAlert size={13} /> <span>{msg}</span>
    </div>
  );
}

function PwInput({
  id, value, onChange, err, autoComplete,
}: {
  id: string; value: string; onChange: (v: string) => void; err?: string;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="ax-pw">
      <input
        id={id}
        className={`ax-input ${err ? "err" : ""}`}
        type={show ? "text" : "password"}
        value={value}
        autoComplete={autoComplete}
        placeholder="••••••••"
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!err}
      />
      <button type="button" className="ax-eye" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((v) => !v)}>
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.6-.3-2.3H12v4.3h6.5c-.3 1.6-1.2 3-2.5 3.9v3.2h4c2.3-2.1 3.5-5.2 3.5-9.1z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-4-3.2c-1.1.7-2.5 1.2-4 1.2-3 0-5.6-2-6.5-4.8H1.4v3.4C3.4 21.4 7.4 24 12 24z" />
      <path fill="#FBBC05" d="M5.5 14.3c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3V6.3H1.4C.5 8 0 10 0 12s.5 4 1.4 5.7l4.1-3.4z" />
      <path fill="#EA4335" d="M12 4.9c1.8 0 3.3.6 4.6 1.8L20 3.2C18 1.2 15.2 0 12 0 7.4 0 3.4 2.6 1.4 6.3l4.1 3.4C6.4 6.9 9 4.9 12 4.9z" />
    </svg>
  );
}
function MsGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="2" width="9.6" height="9.6" fill="#F25022" />
      <rect x="12.4" y="2" width="9.6" height="9.6" fill="#7FBA00" />
      <rect x="2" y="12.4" width="9.6" height="9.6" fill="#00A4EF" />
      <rect x="12.4" y="12.4" width="9.6" height="9.6" fill="#FFB900" />
    </svg>
  );
}

type RunResult = { ok: boolean; error?: string; to: string };
type SubmitMeta = {
  label: string;
  note?: string;
  okTitle: string;
  okNote?: string;
  run: () => RunResult;
};

/* ------------------------------------------------------------------ main page ------------------------------------------------------------------ */

type Mode = "signin" | "create" | "join";
type Veil = { kind: "busy"; label: string; note?: string } | { kind: "ok"; title: string; note?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthPage() {
  const auth = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const rootRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<Mode>("signin");
  const [veil, setVeil] = useState<Veil | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [exit, setExit] = useState<{ to: string } | null>(null);

  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  /* Redirect instantly if someone arrives already signed-in / with a pending request. */
  const startedAuthed = useRef(Boolean(auth.session) || Boolean(auth.pendingRequest)).current;
  useEffect(() => {
    if (startedAuthed) setExit({ to: auth.pendingRequest ? "/auth/pending" : "/" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Extremely subtle pointer parallax on the background layers. */
  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const nx = (e.clientX / window.innerWidth) * 2 - 1;
        const ny = (e.clientY / window.innerHeight) * 2 - 1;
        rootRef.current?.style.setProperty("--px", (nx * 14).toFixed(2));
        rootRef.current?.style.setProperty("--py", (ny * 9).toFixed(2));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  const busy = veil?.kind === "busy";
  const done = veil?.kind === "ok";

  const submit = (m: SubmitMeta) => {
    if (busy || done) return;
    setAlert(null);
    setVeil({ kind: "busy", label: m.label, note: m.note });
    later(() => {
      const res = m.run();
      if (!res.ok) {
        setVeil(null);
        setAlert(res.error ?? "Something went wrong. Please try again.");
        return;
      }
      setVeil({ kind: "ok", title: m.okTitle, note: m.okNote });
      later(() => setExit({ to: res.to }), 1050);
    }, 900);
  };

  const switchMode = (m: Mode) => {
    if (busy || done) return;
    setMode(m);
    setAlert(null);
    setVeil(null);
  };

  if (exit) return <Navigate to={exit.to} replace />;

  return (
    <div className="authx" ref={rootRef}>
      {/* ================= animated logistics stage ================= */}
      <div className="ax-stage" aria-hidden="true">
        <div className="ax-gridlines" />
        <div className="ax-gridlines--pan ax-gridlines" />
        <div className="ax-blob ax-blob--a" />
        <div className="ax-blob ax-blob--b" />
        <div className="ax-scrim" />

        <div className="ax-parallax ax-parallax--2" style={{ position: "absolute", inset: 0 }}>
          <RouteNetwork />
        </div>

        <div className="ax-parallax" style={{ position: "absolute", left: "40%", right: 0, bottom: 0, top: "52%", zIndex: 1 }}>
          <div className="ax-wh">
            <WarehouseShape />
          </div>
        </div>

        {/* road lanes + trucks */}
        <div className="ax-lanes ax-parallax">
          <div className="ax-lane ax-lane--a">
            <div className="ax-truck-run ax-parallax--2" style={{ animationDuration: "26s", opacity: 0.5 }}>
              <TruckShape w={150} />
              <span className="ax-truck-head" />
            </div>
            <div className="ax-truck-run" style={{ animationDuration: "44s", animationDelay: "-18s", opacity: 0.28, marginTop: 2 }}>
              <TruckShape w={112} />
            </div>
          </div>
          <div className="ax-lane ax-lane--b">
            <div className="ax-truck-run ax-truck-run--rev" style={{ animationDuration: "34s", animationDelay: "-9s", opacity: 0.36 }}>
              <span style={{ display: "inline-block", transform: "scaleX(-1)" }}><TruckShape w={132} /></span>
            </div>
          </div>
          <div className="ax-lane ax-lane--c">
            <div className="ax-truck-run" style={{ animationDuration: "58s", opacity: 0.16 }}>
              <TruckShape w={200} />
            </div>
          </div>
        </div>

        {/* AGV aisle */}
        <div className="ax-robot-wrap ax-parallax">
          <div className="ax-robot-run">
            <RobotShape />
          </div>
        </div>

        {/* floating parcels */}
        <div className="ax-parallax ax-parcel-outer" style={{ position: "absolute", left: "47%", top: "30%", zIndex: 1 }}>
          <div className="ax-parcel ax-parcel--hot" style={{ animationDelay: "-2s" }} />
        </div>
        <div className="ax-parallax--2 ax-parcel-outer" style={{ position: "absolute", left: "60%", top: "58%", zIndex: 1 }}>
          <div className="ax-parcel" style={{ animationDelay: "-5s", animationDuration: "9s" }} />
        </div>
        <div className="ax-parallax ax-parcel-outer" style={{ position: "absolute", left: "88%", top: "72%", zIndex: 1 }}>
          <div className="ax-parcel" style={{ animationDelay: "-1s", animationDuration: "8s" }} />
        </div>
        <div className="ax-parallax--2 ax-parcel-outer" style={{ position: "absolute", left: "16%", top: "38%", zIndex: 1, opacity: 0.5 }}>
          <div className="ax-parcel ax-parcel--lg" style={{ animationDelay: "-7s", animationDuration: "11s" }} />
        </div>

        {/* product copy on the open right side */}
        <div className="ax-copy ax-parallax">
          <div className="kicker"><span className="ax-dot" /> Smart India Hackathon 2026 · PS 26062 · MoES · NCPOR</div>
          <h2>
            Polar expedition logistics, run like a smart <em>operations control tower</em>.
          </h2>
          <p>
            One expedition, one operational system — planning, cargo, fleet, assets,
            inventory, field ops and emergency response on a single governed network.
          </p>
          <div className="chips">
            {["EXPEDITIONS", "CARGO", "FLEET & ASSETS", "INVENTORY", "FIELD OPS", "RBAC · RLS", "AUDIT"].map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        </div>

        <div className="ax-credit">
          Team <b>ARCHITECTS</b> — “We don’t just build software — we architect solutions.”
        </div>
        <div className="ax-mobdim" />
      </div>

      {/* ================= auth card ================= */}
      <div className="ax-frame">
        <div className="ax-group">
          <div className="ax-card">
            <div className="ax-brand">
              <div className="ax-brand-mark"><img className="traxis-logo-img" src="/traxis-logo.png" alt="TRAXIS logo" /></div>
              <div>
                <div className="ax-brand-name">TRAXIS</div>
                <div className="ax-brand-tag"><b>ONE EXPEDITION.</b> ONE OPERATIONAL SYSTEM.</div>
              </div>
            </div>

            <div className="ax-modes" role="tablist" aria-label="Authentication mode">
              {([
                { id: "signin", label: "Sign in" },
                { id: "create", label: "Sign up" },
              ] as { id: Mode; label: string }[]).map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={mode === t.id}
                  className={mode === t.id ? "on" : ""}
                  onClick={() => switchMode(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div key={mode} className="ax-head">
              {mode === "signin" && <h1>Welcome back</h1>}
              {mode === "create" && <h1>Create your account</h1>}
              {mode === "join" && <h1>Request access</h1>}
              <p>
                {mode === "signin" && "Sign in to manage your logistics operations."}
                {mode === "create" && "Start managing your logistics operations smarter."}
                {mode === "join" && "Join an existing organization — an administrator must approve your request."}
              </p>
            </div>

            {alert && (
              <div className="ax-alert" role="alert" style={{ marginTop: 14 }}>
                <CircleAlert size={15} />
                <div>{alert}</div>
              </div>
            )}

            <div key={`${mode}-stack`}>
              {mode === "signin" && <SignInForm auth={auth} submit={submit} disabled={!!veil} toast={toast} onMode={switchMode} />}
              {mode === "create" && <CreateForm auth={auth} submit={submit} disabled={!!veil} toast={toast} onMode={switchMode} />}
              {mode === "join" && <JoinForm auth={auth} submit={submit} disabled={!!veil} toast={toast} onMode={switchMode} />}
            </div>


            {veil && (
              <div className="ax-veil2" aria-live="polite">
                {veil.kind === "busy" && (
                  <>
                    <div className="ax-loader">
                      <div className="ax-loader-route">
                        <span className="line" />
                        <span className="term" />
                        <span className="term" style={{ position: "absolute", right: 0 }} />
                        <span className="loadertruck"><Truck size={24} /></span>
                      </div>
                      <div className="ax-progressbar"><span /></div>
                    </div>
                    <h3>{veil.label}</h3>
                    {veil.note && <p>{veil.note}</p>}
                  </>
                )}
                {veil.kind === "ok" && (
                  <div className="ax-ok">
                    <div className="ax-ring"><Check size={34} strokeWidth={3} /></div>
                    <h3>{veil.title}</h3>
                    {veil.note && <p>{veil.note}</p>}
                    <div className="ax-route-tick" aria-hidden="true">
                      <i /><i /><i /><i />
                      <Truck size={15} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="ax-under">
            <span>© 2026 Team ARCHITECTS · Smart India Hackathon</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ sign in ------------------------------------------------------------------ */

function SignInForm({
  auth, submit, disabled, toast, onMode,
}: {
  auth: ReturnType<typeof useAuth>; submit: (m: SubmitMeta) => void; disabled: boolean;
  toast: ReturnType<typeof useToast>; onMode: (m: Mode) => void;
}) {
  const [email, setEmail] = useState(() => localStorage.getItem("traxis.rememberEmail") ?? "siddhesh@traxis-demo.in");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(() => localStorage.getItem("traxis.remember") === "1");
  const [showReset, setShowReset] = useState(false);
  const [errs, setErrs] = useState<{ email?: string; password?: string }>({});

  const ssoInfo = () =>
    toast.push("info", "Single sign-on arrives with the live identity provider (Supabase Auth) once integrated. For now, use email + password for this build.");

  const run = (): RunResult => {
    const e = email.trim();
    const v: typeof errs = {};
    if (!e) v.email = "Enter your email address.";
    else if (!EMAIL_RE.test(e)) v.email = "That doesn’t look like a valid email.";
    if (!password) v.password = "Enter your password.";
    setErrs(v);
    if (Object.keys(v).length) return { ok: false, to: "/" };
    const r = auth.signIn(e, password);
    if (!r.ok) return { ok: false, error: r.error, to: "/" };
    if (remember) {
      localStorage.setItem("traxis.remember", "1");
      localStorage.setItem("traxis.rememberEmail", e);
    } else {
      localStorage.removeItem("traxis.remember");
      localStorage.removeItem("traxis.rememberEmail");
    }
    const pending = Boolean(r.snapshot && !r.snapshot.session);
    const u = DEMO_USERS.find((x) => x.email.toLowerCase() === e.toLowerCase());
    return {
      ok: true,
      to: pending ? "/auth/pending" : "/",
      ...(u ? { okNote: pending ? "Your request is pending administrator approval." : `Welcome back, ${u.fullName.split(" ")[0]} — opening your workspace…` } : {}),
    };
  };

  const onSignIn = (ev: { preventDefault: () => void }) => {
    ev.preventDefault();
    const u = DEMO_USERS.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    submit({
      label: "Verifying credentials…",
      okTitle: u ? `Welcome back, ${u.fullName.split(" ")[0]}` : "Signed in",
      okNote: u ? "Credentials verified — opening your workspace…" : "Opening your operations workspace…",
      run,
    });
  };

  return (
    <form className="ax-stack" noValidate onSubmit={onSignIn}>
      <div className="ax-field">
        <label className="ax-label" htmlFor="si-email">Work email <span className="req">*</span></label>
        <input id="si-email" name="email" className={`ax-input ${errs.email ? "err" : ""}`} type="email"
          value={email} autoComplete="email" placeholder="you@logistics.org" autoFocus
          onChange={(e) => { setEmail(e.target.value); setErrs((s) => ({ ...s, email: undefined })); }} />
        <FieldErr msg={errs.email} />
      </div>
      <div className="ax-field">
        <div className="ax-label">
          <label htmlFor="si-password">Password <span className="req">*</span></label>
          <button type="button" className="ax-link ax-link-inline ax-link--dim" onClick={() => setShowReset((v) => !v)}>Forgot password?</button>
        </div>
        <PwInput id="si-password" value={password} autoComplete="current-password" err={errs.password} onChange={(v) => { setPassword(v); setErrs((s) => ({ ...s, password: undefined })); }} />
        <FieldErr msg={errs.password} />
      </div>
      {showReset && (
        <div className="ax-info" style={{ animation: "axFadeUp .3s ease both" }}>
          <KeyRound size={15} />
          <div>
            Password reset runs through the live identity provider (Supabase Auth) once integrated.
            Until then, credentials for this build are local to the browser.
          </div>
        </div>
      )}
      <div className="ax-rowline">
        <label className="ax-check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span className="ax-box"><Check size={13} strokeWidth={3.5} /></span>
          Keep me signed in on this device
        </label>
      </div>
      <button className="ax-submit" type="submit" disabled={disabled}>
        Sign in <ArrowRight size={16} />
      </button>

      <div className="ax-or">or continue with</div>
      <div className="ax-sso">
        <button type="button" className="ax-sso-btn" onClick={ssoInfo}><GoogleGlyph /> Google</button>
        <button type="button" className="ax-sso-btn" onClick={ssoInfo}><MsGlyph /> Microsoft</button>
      </div>

      <hr className="ax-divider-soft" />
      <div className="ax-foot-cta">
        New to TRAXIS?{" "}
        <button type="button" className="ax-switchlink" onClick={() => onMode("create")}>Create your account</button>
        <span className="ax-hint" style={{ display: "block", marginTop: 6 }}>
          Working at an existing organization?{" "}
          <button type="button" className="ax-link ax-link--dim" onClick={() => onMode("join")}>Request access instead</button>
        </span>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ sign up (create organization) ------------------------------------------------------------------ */

function CreateForm({
  auth, submit, disabled, toast, onMode,
}: {
  auth: ReturnType<typeof useAuth>; submit: (m: SubmitMeta) => void; disabled: boolean;
  toast: ReturnType<typeof useToast>; onMode: (m: Mode) => void;
}) {
  const [f, setF] = useState({ name: "", email: "", company: "", phone: "", password: "", confirm: "" });
  const [terms, setTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  const ssoInfo = () =>
    toast.push("info", "Single sign-on arrives with the live identity provider (Supabase Auth) once integrated. For now, use email + password for this build.");

  const run = (): RunResult => {
    const v: Record<string, string> = {};
    if (f.name.trim().length < 2) v.name = "Enter your full name.";
    if (!f.email.trim()) v.email = "Enter your work email.";
    else if (!EMAIL_RE.test(f.email.trim())) v.email = "Enter a valid email address.";
    if (f.company.trim().length < 2) v.company = "Company or organization name is required.";
    if (f.password.length < 6) v.password = "Use at least 6 characters.";
    if (f.confirm !== f.password) v.confirm = "Passwords don’t match.";
    if (!terms) v.terms = "Please accept the terms to continue.";
    setErrs(v);
    if (Object.keys(v).length) return { ok: false, to: "/" };

    const r = auth.registerOrganization({
      fullName: f.name.trim(),
      email: f.email.trim(),
      password: f.password,
      orgName: f.company.trim(),
      contactEmail: f.email.trim(),
      contactPhone: f.phone.trim() || undefined,
    });
    if (!r.ok) return { ok: false, error: r.error, to: "/" };
    return { ok: true, to: "/" };
  };

  const termsNote = () =>
    toast.push("info", "Full Terms of Service and Privacy Policy open in the production portal. Creating an account also creates the organization — you become its MAIN_ADMIN.");

  return (
    <form className="ax-stack" noValidate onSubmit={(ev) => { ev.preventDefault(); submit({ label: "Creating your organization…", note: "Registering workspace & administrator", okTitle: `Welcome, ${f.name.split(" ")[0] || "organizer"}`, okNote: "Organization created — you are its MAIN_ADMIN. Opening your workspace…", run }); }}>
      <div className="ax-2col">
        <div className="ax-field">
          <label className="ax-label" htmlFor="cu-name">Full name <span className="req">*</span></label>
          <input id="cu-name" className={`ax-input ${errs.name ? "err" : ""}`} value={f.name} autoComplete="name" placeholder="Aarav Sharma"
            onChange={set("name")} aria-invalid={!!errs.name} autoFocus />
          <FieldErr msg={errs.name} />
        </div>
        <div className="ax-field">
          <label className="ax-label" htmlFor="cu-email">Work email <span className="req">*</span></label>
          <input id="cu-email" className={`ax-input ${errs.email ? "err" : ""}`} type="email" value={f.email} autoComplete="email" placeholder="you@logistics.org"
            onChange={set("email")} aria-invalid={!!errs.email} />
          <FieldErr msg={errs.email} />
        </div>
      </div>
      <div className="ax-2col">
        <div className="ax-field">
          <label className="ax-label" htmlFor="cu-company">Company / organization <span className="req">*</span></label>
          <input id="cu-company" className={`ax-input ${errs.company ? "err" : ""}`} value={f.company} autoComplete="organization" placeholder="National Polar Research Logistics Co."
            onChange={set("company")} aria-invalid={!!errs.company} />
          <div className="ax-hint">Your account creates this organization — you become its MAIN_ADMIN.</div>
          <FieldErr msg={errs.company} />
        </div>
        <div className="ax-field">
          <label className="ax-label" htmlFor="cu-phone">Phone number</label>
          <input id="cu-phone" className="ax-input" type="tel" value={f.phone} autoComplete="tel" placeholder="+91 98…"
            onChange={set("phone")} />
        </div>
      </div>
      <div className="ax-2col">
        <div className="ax-field">
          <label className="ax-label" htmlFor="cu-password">Password <span className="req">*</span></label>
          <PwInput id="cu-password" value={f.password} autoComplete="new-password" err={errs.password} onChange={(v) => setF((s) => ({ ...s, password: v }))} />
          <div className="ax-hint">At least 6 characters.</div>
          <FieldErr msg={errs.password} />
        </div>
        <div className="ax-field">
          <label className="ax-label" htmlFor="cu-confirm">Confirm password <span className="req">*</span></label>
          <PwInput id="cu-confirm" value={f.confirm} autoComplete="new-password" err={errs.confirm} onChange={(v) => setF((s) => ({ ...s, confirm: v }))} />
          <FieldErr msg={errs.confirm} />
        </div>
      </div>

      {showTerms && (
        <div className="ax-info" style={{ animation: "axFadeUp .3s ease both" }}>
          <ShieldCheck size={15} />
          <div>
            Creating an account establishes your organization and grants you the <b>MAIN_ADMIN</b> role with full
            administrative authority. Members who join later request access and are approved by an administrator —
            nothing is granted automatically.
          </div>
        </div>
      )}

      <div className="ax-field">
        <label className="ax-check" htmlFor="cu-terms">
          <input id="cu-terms" type="checkbox" checked={terms} onChange={(e) => { setTerms(e.target.checked); setErrs((s) => { const c = { ...s }; delete c.terms; return c; }); }} />
          <span className="ax-box"><Check size={13} strokeWidth={3.5} /></span>
          <span>
            I agree to the{" "}
            <button type="button" className="ax-link" onClick={termsNote}>platform terms</button>{" "}
            &amp; <button type="button" className="ax-link" onClick={() => setShowTerms((v) => !v)}>what this creates</button>
          </span>
        </label>
        <FieldErr msg={errs.terms} />
      </div>

      <button className="ax-submit" type="submit" disabled={disabled}>
        <Building2 size={16} /> Create account
      </button>

      <div className="ax-or">or continue with</div>
      <div className="ax-sso">
        <button type="button" className="ax-sso-btn" onClick={termsNote}><GoogleGlyph /> Google</button>
        <button type="button" className="ax-sso-btn" onClick={termsNote}><MsGlyph /> Microsoft</button>
      </div>

      <hr className="ax-divider-soft" />
      <div className="ax-foot-cta">
        Already have an account?{" "}
        <button type="button" className="ax-switchlink" onClick={() => onMode("signin")}>Sign in</button>
        <span className="ax-hint" style={{ display: "block", marginTop: 6 }}>
          Joining an existing organization?{" "}
          <button type="button" className="ax-link ax-link--dim" onClick={() => onMode("join")}>Request access instead</button>
        </span>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ request access ------------------------------------------------------------------ */

function JoinForm({
  auth, submit, disabled, toast, onMode,
}: {
  auth: ReturnType<typeof useAuth>; submit: (m: SubmitMeta) => void; disabled: boolean;
  toast: ReturnType<typeof useToast>; onMode: (m: Mode) => void;
}) {
  const [f, setF] = useState({
    name: "", email: "", password: "", adminEmail: "",
    roleCode: "", responsibilities: "", stationId: "", expeditionId: "",
  });
  const [probe, setProbe] = useState<AdminProbe | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  /** Editing the admin email invalidates any previous probe result. */
  const onAdminEmailChange = (e: ChangeEvent<HTMLInputElement>) => {
    set("adminEmail")(e);
    setProbe(null);
    setOrgId(null);
    setOrgName(null);
    setErrs((prev) => (prev.adminEmail ? { ...prev, adminEmail: "" } : prev));
  };

  /** Single admin-email probe (canonical resolver — no local duplicate). */
  const probeOrg = () => {
    const email = f.adminEmail.trim();
    if (!email) {
      setProbe(null);
      setOrgId(null);
      setOrgName(null);
      return;
    }
    const res = probeAdminEmail(email);
    setProbe(res);
    if (res.kind === "admin") {
      if (res.orgs.length === 1) {
        setOrgId(res.orgs[0].organization_id);
        setOrgName(res.orgs[0].name);
        setErrs((prev) => ({ ...prev, adminEmail: "" }));
      } else {
        const stillValid = (id: string | null) => !!id && res.orgs.some((o) => o.organization_id === id);
        const chosen = stillValid(orgId) ? (orgId as string) : res.orgs[0].organization_id;
        setOrgId(chosen);
        setOrgName(res.orgs.find((o) => o.organization_id === chosen)!.name);
        setErrs((prev) => ({ ...prev, adminEmail: "" }));
      }
    } else {
      setOrgId(null);
      setOrgName(null);
      setErrs((prev) => ({
        ...prev,
        adminEmail: res.kind === "no_account" ? JOIN_MESSAGES.no_account(res.email) : JOIN_MESSAGES.not_admin(res.email),
      }));
    }
  };

  const orgStations = useMemo(
    () => orgId ? (demoStore.list("stations").filter((s) => (s as { organization_id: string }).organization_id === orgId) as { id: string; name: string; code: string }[]) : [],
    [orgId],
  );
  const orgExpeditions = useMemo(
    () => orgId ? (demoStore.list("expeditions").filter((x) => (x as { organization_id: string }).organization_id === orgId) as { id: string; expedition_code: string }[]) : [],
    [orgId],
  );

  const ssoInfo = () =>
    toast.push("info", "Single sign-on arrives with the live identity provider (Supabase Auth) once integrated. For now, use email + password for this build.");

  const run = (): RunResult => {
    const email = f.adminEmail.trim();
    const v: Record<string, string> = {};
    if (f.name.trim().length < 2) v.name = "Enter your full name.";
    if (!f.email.trim() || !EMAIL_RE.test(f.email.trim())) v.email = "Enter a valid email address.";
    if (f.password.length < 6) v.password = "Use at least 6 characters.";
    if (!email) v.adminEmail = JOIN_MESSAGES.missingAdminEmail;
    // Probe again at submit so the check is never stale.
    const res = email ? (probe && probe.email === normalizeEmail(email) ? probe : probeAdminEmail(email)) : null;
    if (email && res) {
      if (res.kind === "no_account") v.adminEmail = JOIN_MESSAGES.no_account(email);
      else if (res.kind === "not_admin") v.adminEmail = JOIN_MESSAGES.not_admin(email);
      else if (res.kind === "admin" && res.orgs.length > 1 && !orgId)
        v.adminEmail = JOIN_MESSAGES.orgPicker(email);
    }
    if (!f.roleCode) v.roleCode = "Pick a suggested role.";
    if (f.responsibilities.trim().length < 10) v.responsibilities = "Tell the administrator what you’ll work on (min 10 characters).";
    setErrs(v);
    if (Object.keys(v).length || !res || res.kind !== "admin") return { ok: false, to: "/" };

    const targetOrg = orgId ?? res.orgs[0].organization_id;
    const r = auth.submitJoinRequest({
      fullName: f.name.trim(),
      email: f.email.trim(),
      password: f.password,
      adminEmail: email,
      roleLabel: f.roleCode,
      responsibilities: f.responsibilities.trim(),
      suggestedRoleCode: f.roleCode,
      stationId: f.stationId || null,
      expeditionId: f.expeditionId || null,
      organizationId: targetOrg,
    });
    if (!r.ok) return { ok: false, error: r.error, to: "/" };
    return { ok: true, to: "/auth/pending" };
  };

  const onProbeBlur = () => probeOrg();

  return (
    <form className="ax-stack" noValidate onSubmit={(ev) => { ev.preventDefault(); submit({ label: "Submitting access request…", okTitle: "Request submitted", okNote: orgName ? `An administrator of ${orgName} must approve your access.` : "An administrator must approve your access.", run }); }}>
      <div className="ax-2col">
        <div className="ax-field">
          <label className="ax-label" htmlFor="jo-name">Full name <span className="req">*</span></label>
          <input id="jo-name" className={`ax-input ${errs.name ? "err" : ""}`} value={f.name} autoComplete="name" placeholder="Your name" onChange={set("name")} autoFocus />
          <FieldErr msg={errs.name} />
        </div>
        <div className="ax-field">
          <label className="ax-label" htmlFor="jo-email">Work email <span className="req">*</span></label>
          <input id="jo-email" className={`ax-input ${errs.email ? "err" : ""}`} type="email" value={f.email} autoComplete="email" onChange={set("email")} />
          <FieldErr msg={errs.email} />
        </div>
      </div>
      <div className="ax-2col">
        <div className="ax-field">
          <label className="ax-label" htmlFor="jo-admin">Admin email <span className="req">*</span></label>
          <input id="jo-admin" className={`ax-input ${errs.adminEmail ? "err" : ""}`} value={f.adminEmail} placeholder="main.admin@logistics.org"
            onChange={onAdminEmailChange} onBlur={onProbeBlur} />
          <div className="ax-hint">Ask an administrator of the organization for their email.</div>
          <FieldErr msg={errs.adminEmail} />
        </div>
        <div className="ax-field">
          <label className="ax-label" htmlFor="jo-password">Password <span className="req">*</span></label>
          <PwInput id="jo-password" value={f.password} autoComplete="new-password" err={errs.password} onChange={(v) => setF((s) => ({ ...s, password: v }))} />
          <FieldErr msg={errs.password} />
        </div>
      </div>

      {orgName && (
        <div className="ax-info" style={{ animation: "axFadeUp .3s ease both" }}>
          <Building2 size={15} />
          <div>Requesting access to <b>{orgName}</b> — you will <b>not</b> gain access automatically.</div>
        </div>
      )}

      {probe?.kind === "admin" && probe.orgs.length > 1 && (
        <div className="ax-field" style={{ animation: "axFadeUp .3s ease both" }}>
          <label className="ax-label" htmlFor="jo-org">Organization <span className="req">*</span></label>
          <select
            id="jo-org"
            className="ax-input"
            value={orgId ?? ""}
            onChange={(e) => {
              const picked = e.target.value;
              setOrgId(picked);
              setOrgName(probe.orgs.find((o) => o.organization_id === picked)?.name ?? null);
              setErrs((prev) => (prev.adminEmail ? { ...prev, adminEmail: "" } : prev));
            }}
          >
            {probe.orgs.map((o) => (
              <option key={o.organization_id} value={o.organization_id}>{o.name}</option>
            ))}
          </select>
          <div className="ax-hint">
            {probe.email} administers {probe.orgs.length} organizations — pick the one you are joining.
          </div>
        </div>
      )}

      <div className="ax-2col">
        <div className="ax-field">
          <label className="ax-label" htmlFor="jo-role">Suggested role <span className="req">*</span></label>
          <select id="jo-role" className={`ax-input ${errs.roleCode ? "err" : ""}`} value={f.roleCode} onChange={set("roleCode")}>
            <option value="">Choose a role…</option>
            {["LOGISTICS_OFFICER", "STATION_INCHARGE", "EXPEDITION_INCHARGE", "ASSET_MANAGER", "PERSONNEL_OFFICER", "VIEWER"].map((r) => (
              <option key={r} value={r}>{r.replace(/_/g, " ")}</option>
            ))}
          </select>
          <FieldErr msg={errs.roleCode} />
        </div>
        <div className="ax-field">
          <label className="ax-label" htmlFor="jo-station">Duty station <span style={{ fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>optional</span></label>
          <select id="jo-station" className="ax-input" value={f.stationId} onChange={set("stationId")} disabled={!orgId}>
            <option value="">{orgId ? "Any / not specified" : "Enter admin email first"}</option>
            {orgStations.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </select>
        </div>
      </div>
      <div className="ax-field">
        <label className="ax-label" htmlFor="jo-exp">Expedition <span style={{ fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>optional</span></label>
        <select id="jo-exp" className="ax-input" value={f.expeditionId} onChange={set("expeditionId")} disabled={!orgId}>
          <option value="">{orgId ? "Any / not specified" : "Enter admin email first"}</option>
          {orgExpeditions.map((x) => <option key={x.id} value={x.id}>{x.expedition_code}</option>)}
        </select>
      </div>
      <div className="ax-field">
        <label className="ax-label" htmlFor="jo-why">Responsibilities / reason <span className="req">*</span></label>
        <textarea id="jo-why" className={`ax-input ${errs.responsibilities ? "err" : ""}`} value={f.responsibilities}
          onChange={set("responsibilities")} placeholder="What you will work on and why you need access…" />
        <FieldErr msg={errs.responsibilities} />
      </div>

      <button className="ax-submit" type="submit" disabled={disabled}>
        <ShieldCheck size={16} /> Submit access request
      </button>

      <hr className="ax-divider-soft" />
      <div className="ax-foot-cta">
        Already have an account?{" "}
        <button type="button" className="ax-switchlink" onClick={() => onMode("signin")}>Sign in</button>
        <span className="ax-hint" style={{ display: "block", marginTop: 6 }}>
          Starting a new organization?{" "}
          <button type="button" className="ax-link ax-link--dim" onClick={() => onMode("create")}>Create your account</button>
        </span>
      </div>
    </form>
  );
}
