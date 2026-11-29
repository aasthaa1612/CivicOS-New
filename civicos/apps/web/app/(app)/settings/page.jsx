import "./page.css";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Card, ErrorNote } from "@/components/ui";
import { when } from "@/lib/complaints";
import { changePlan } from "./actions";
import { requireSession } from "@/lib/auth";
import { canAccess } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
export const metadata = { title: "Settings" };
export default async function SettingsPage({ searchParams }) {
    const sp = await searchParams;
    const session = await requireSession();
    if (!canAccess(session.role, "/settings"))
        redirect("/dashboard");
    const supabase = await createClient();
    const [{ data: org }, { data: departments }] = await Promise.all([
        supabase.from("organizations").select("name, slug, status, plan_code, created_at, plans(name, limits)").eq("id", session.orgId).maybeSingle(),
        supabase.from("departments").select("id, name, code").order("name"),
    ]);
    const embeddedPlan = (Array.isArray(org?.plans) ? org?.plans[0] : org?.plans);
    const [usageRes, auditRes] = await Promise.all([
        supabase.rpc("usage_summary"),
        supabase.rpc("audit_recent", { p_limit: 40 }),
    ]);
    const usage = usageRes.data;
    const plan = usage?.plan ?? embeddedPlan;
    const audit = auditRes.data ?? [];
    const auditEnabled = plan?.limits?.audit_logs === true;
    const meters = usage
        ? [
            ["Staff users", usage.usage.staff_users, plan?.limits?.max_users],
            ["Documents", usage.usage.documents, plan?.limits?.max_documents],
            ["Assistant questions this month", usage.usage.ai_queries, plan?.limits?.ai_queries_per_month],
        ]
        : [];
    return (<div className="mx-auto max-w-4xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <p className="-mt-3 text-sm text-muted">Employees are added and managed on the <Link href="/employees" className="text-accent hover:underline">Employees</Link> page.</p>
      <ErrorNote message={typeof sp.error === "string" ? sp.error : undefined}/>
      {typeof sp.added === "string" ? <p role="status" className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-ink">{sp.added}</p> : null}

      <Card className="p-5">
        <h2 className="text-sm font-medium">Organization</h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Name</dt>
            <dd className="mt-1">{org?.name}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Workspace ID</dt>
            <dd className="mt-1 font-mono text-xs">{org?.slug}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Status</dt>
            <dd className="mt-1 capitalize">{org?.status}</dd>
          </div>
        </dl>
      </Card>

      <Card className="p-5" id="plan">
        <h2 className="text-sm font-medium">Plan and usage: {plan?.name ?? org?.plan_code}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {meters.map(([label, used, limit]) => {
            const max = typeof limit === "number" ? limit : null;
            const pct = max ? Math.min(100, (100 * used) / max) : 0;
            return (<div key={label}>
                <p className="text-xs text-muted">{label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {used}
                  <span className="ml-1 text-xs font-normal text-muted">{max == null ? "· unlimited" : `of ${max}`}</span>
                </p>
                {max != null ? (<span className="mt-1.5 block h-1.5 rounded-full bg-raised">
                    <span className={`block h-1.5 rounded-full ${pct >= 100 ? "bg-status-critical" : "bg-series-1"}`} style={{ width: `${pct}%` }}/>
                  </span>) : null}
              </div>);
        })}
        </div>
        {usage ? (<p className="mt-3 text-xs text-faint">
            Also this month: {usage.usage.api_calls} API calls. {usage.usage.residents} resident account{usage.usage.residents === 1 ? "" : "s"} (not counted against the plan).
          </p>) : null}

        <div className="stagger mt-5 grid gap-3 sm:grid-cols-3">
          {(usage?.plans ?? []).map((p) => {
            const current = p.code === org?.plan_code;
            const lim = (k) => (p.limits[k] == null ? "Unlimited" : String(p.limits[k]));
            return (<div key={p.code} className={`rounded-lg border p-4 text-xs ${current ? "border-accent/50" : "border-line"}`}>
                <p className="text-sm font-medium text-ink">{p.name}</p>
                <ul className="mt-2 space-y-1 text-muted">
                  <li>{lim("max_users")} staff users</li>
                  <li>{lim("max_documents")} documents</li>
                  <li>{lim("ai_queries_per_month")} assistant questions a month</li>
                  <li>{p.limits.audit_logs === true ? "Audit log" : "No audit log"}</li>
                </ul>
                {current ? (<p className="mt-3 font-medium text-accent">Current plan</p>) : (<form action={changePlan} className="mt-3">
                    <input type="hidden" name="plan" value={p.code}/>
                    <button type="submit" className="rounded-lg border border-line px-3 py-1.5 text-ink hover:bg-raised">Switch (test mode)</button>
                  </form>)}
              </div>);
        })}
        </div>
        <p className="mt-3 text-xs text-faint">
          Test mode: no payment provider is connected and no money is taken. Switching changes the limits above so they can be tried.
          {usage?.subscription?.provider === "test_mode" ? ` Current subscription started ${when(usage.subscription.since)} in test mode.` : ""}
        </p>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-medium">Departments ({departments?.length ?? 0})</h2>
        <p className="mt-1 text-xs text-muted">A department officer placed in a department sees and acts on that department&apos;s work only. Set each person&apos;s department on the Employees page.</p>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {(departments ?? []).map((d) => (<li key={d.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm">
              {d.name}
              <span className="font-mono text-xs text-faint">{d.code}</span>
            </li>))}
        </ul>
      </Card>
      <Card className="p-5" id="audit">
        <h2 className="text-sm font-medium">Audit log</h2>
        {auditEnabled ? (audit.length ? (<ul className="mt-3 max-h-80 space-y-1.5 overflow-auto text-xs">
              {audit.map((a, i) => (<li key={i} className="grid grid-cols-[150px_70px_1fr] gap-3 text-muted">
                  <span className="tabular-nums">{when(a.at)}</span>
                  <span className="text-ink">{a.action.toLowerCase()}</span>
                  <span>{a.entity.replace(/_/g, " ")}{a.summary ? `: ${a.summary}` : ""} <span className="text-faint">by {a.actor}</span></span>
                </li>))}
            </ul>) : <p className="mt-2 text-xs text-muted">No changes recorded yet.</p>) : (<p className="mt-2 text-xs text-muted">
            Changes to the organization, users and subscriptions are always recorded. Viewing the log is an Enterprise plan feature; switch plan above (test mode) to see it.
          </p>)}
      </Card>
    </div>);
}
