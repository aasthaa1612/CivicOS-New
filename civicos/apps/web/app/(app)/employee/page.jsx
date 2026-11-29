import Link from "next/link";
import { AlertTriangle, CheckCircle2, ClipboardList, Clock, Hammer, Inbox } from "lucide-react";
import { KpiCard } from "@/components/dashboard/panels";
import { SeverityBadge, StatusBadge } from "@/components/complaints/badges";
import { ChangePassword } from "@/components/employee/change-password";
import { ErrorNote } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { when } from "@/lib/complaints";
import { ROLE_LABEL } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { complaintAction } from "../complaints/actions";
import { taskAction } from "../tasks/actions";

export const metadata = { title: "My work" };

const btn = "inline-flex items-center justify-center rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:brightness-110";
const quiet = "inline-flex items-center justify-center rounded-lg border border-line px-3 py-1.5 text-sm text-ink hover:bg-raised";
const input = "w-full rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none";
const VIEWS = { active: "Active", resolved: "Awaiting verification", closed: "Closed", all: "All" };
const DONE = { start: "Marked in progress.", resolve: "Marked resolved. An officer will verify it.", verify: "Verified and closed.",
  reopen: "Reopened.", task: "Task updated." };

/** Employee portal: the signed-in staff member's own complaints and tasks, with the next step for each. */
export default async function EmployeePortal({ searchParams }) {
  const session = await requireSession();
  const sp = await searchParams;
  const view = VIEWS[sp.view] ? sp.view : "active";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_work");
  const d = data ?? { kpis: {}, complaints: [], tasks: [] };
  const k = d.kpis ?? {};
  const officer = session.role === "dept_officer" || session.role === "city_admin";
  const rows = d.complaints.filter((c) => view === "all" ? true
    : view === "active" ? c.status === "assigned" || c.status === "in_progress"
    : view === "resolved" ? c.status === "resolved" : c.status === "verified");
  const counts = {
    active: d.complaints.filter((c) => c.status === "assigned" || c.status === "in_progress").length,
    resolved: d.complaints.filter((c) => c.status === "resolved").length,
    closed: d.complaints.filter((c) => c.status === "verified").length,
    all: d.complaints.length,
  };
  const openTasks = d.tasks.filter((t) => t.status === "open" || t.status === "in_progress");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My work</h1>
          <p className="mt-1 text-sm text-muted">
            {session.fullName} · {ROLE_LABEL[session.role] ?? session.role}. Complaints and tasks assigned to you, with the next step for each.
          </p>
        </div>
        {officer ? <Link href="/complaints?status=classified" className={quiet}>Complaints waiting to be assigned</Link> : null}
      </div>

      {sp.done && DONE[sp.done] ? <p role="status" className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-ink">{DONE[sp.done]}</p> : null}
      <ErrorNote message={typeof sp.error === "string" ? sp.error : error?.message}/>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiCard icon={Inbox} label="New, to start" value={String(k.assigned ?? 0)} note="Assigned to you"/>
        <KpiCard icon={Hammer} label="In progress" value={String(k.in_progress ?? 0)} note="Being worked on"/>
        <KpiCard icon={AlertTriangle} label="Overdue" value={String(k.overdue ?? 0)} note="Past the usual time to close"/>
        <KpiCard icon={Clock} label="Resolved" value={String(k.resolved_7d ?? 0)} note="Last 7 days"/>
        <KpiCard icon={CheckCircle2} label="Closed" value={String(k.closed_30d ?? 0)} note="Verified, last 30 days"/>
        <KpiCard icon={ClipboardList} label="Open tasks" value={String(k.open_tasks ?? 0)} note="Inspections and repairs"/>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Complaints</h2>
          <nav aria-label="Filter complaints" className="flex flex-wrap gap-2 text-sm">
            {Object.entries(VIEWS).map(([key, label]) => (
              <Link key={key} href={`/employee?view=${key}`} aria-current={view === key ? "page" : undefined}
                className={`rounded-lg border px-3 py-1.5 ${view === key ? "border-accent/50 bg-raised text-ink" : "border-line text-muted hover:text-ink"}`}>
                {label} <span className="tabular-nums text-faint">{counts[key]}</span>
              </Link>
            ))}
          </nav>
        </div>

        {rows.length === 0 ? (
          <div className="rounded-xl border border-line bg-panel p-8 text-center text-sm text-muted">
            {d.complaints.length === 0 ? "Nothing is assigned to you yet. New work appears here as soon as an officer assigns it." : "Nothing in this list."}
          </div>
        ) : (
          <ul className="space-y-3">
            {rows.map((c) => (
              <li key={c.id} className="rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/complaints/${c.id}`} className="font-mono text-sm text-accent hover:underline">{c.reference}</Link>
                      <StatusBadge status={c.status}/>
                      <SeverityBadge severity={c.severity}/>
                      {c.overdue ? <span className="rounded-md border border-danger/40 bg-danger/10 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-danger">Overdue</span> : null}
                    </div>
                    <p className="mt-1 text-sm text-ink">{c.category ?? "Uncategorised"} · {c.ward_name ?? c.ward ?? "Ward not given"}</p>
                    <p className="mt-1 text-sm text-muted">{c.description}</p>
                    <p className="mt-1 text-xs text-faint">
                      Reported {when(c.created_at)}{c.assigned_at ? ` · assigned ${when(c.assigned_at)}` : ""}
                      {c.expected_days ? ` · usually closed in ${Math.round(c.expected_days)} days` : ""}
                      {c.lat != null ? <> · <a className="text-accent hover:underline" target="_blank" rel="noopener" href={`https://www.openstreetmap.org/?mlat=${c.lat}&mlon=${c.lon}#map=18/${c.lat}/${c.lon}`}>open location</a></> : null}
                    </p>
                  </div>

                  <div className="w-full shrink-0 sm:w-72">
                    {c.status === "assigned" ? (
                      <form action={complaintAction} className="space-y-2">
                        <input type="hidden" name="id" value={c.id}/><input type="hidden" name="action" value="start"/>
                        <input type="hidden" name="back" value={`/employee?view=${view}`}/>
                        <button type="submit" className={`w-full ${btn}`}>Start work</button>
                      </form>
                    ) : c.status === "in_progress" ? (
                      <form action={complaintAction} className="space-y-2">
                        <input type="hidden" name="id" value={c.id}/><input type="hidden" name="action" value="resolve"/>
                        <input type="hidden" name="back" value={`/employee?view=${view}`}/>
                        <textarea name="note" rows={2} required minLength={5} className={input} placeholder="What was done (visible in the history)"/>
                        <button type="submit" className={`w-full ${btn}`}>Mark resolved</button>
                      </form>
                    ) : c.status === "resolved" && officer ? (
                      <div className="grid grid-cols-2 gap-2">
                        <form action={complaintAction}>
                          <input type="hidden" name="id" value={c.id}/><input type="hidden" name="action" value="verify"/>
                          <input type="hidden" name="back" value={`/employee?view=${view}`}/>
                          <button type="submit" className={`w-full ${btn}`}>Verify &amp; close</button>
                        </form>
                        <form action={complaintAction}>
                          <input type="hidden" name="id" value={c.id}/><input type="hidden" name="action" value="reopen"/>
                          <input type="hidden" name="back" value={`/employee?view=${view}`}/>
                          <button type="submit" className={`w-full ${quiet}`}>Reopen</button>
                        </form>
                      </div>
                    ) : c.status === "resolved" ? (
                      <p className="rounded-lg border border-line px-3 py-2 text-xs text-muted">Resolved {c.resolved_at ? when(c.resolved_at) : ""}. Waiting for an officer to verify it.</p>
                    ) : (
                      <p className="rounded-lg border border-line px-3 py-2 text-xs text-muted">Closed{c.verified_at ? ` ${when(c.verified_at)}` : ""}. No further action.</p>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Tasks <span className="text-faint">({openTasks.length} open)</span></h2>
        {d.tasks.length === 0 ? (
          <div className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-muted">No inspections or repairs are assigned to you.</div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line bg-panel">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>{["Task", "Kind", "Priority", "Due", "Status", ""].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3"><Link href={`/tasks/${t.id}`} className="text-accent hover:underline">{t.reference}</Link><span className="block text-xs text-muted">{t.title}</span></td>
                    <td className="px-4 py-3 capitalize text-muted">{t.kind}</td>
                    <td className="px-4 py-3"><SeverityBadge severity={t.priority}/></td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{t.due_at ? when(t.due_at) : "—"}</td>
                    <td className="px-4 py-3 capitalize text-muted">{String(t.status).replace("_", " ")}</td>
                    <td className="px-4 py-3 text-right">
                      {t.status === "open" ? (
                        <form action={taskAction}>
                          <input type="hidden" name="id" value={t.id}/><input type="hidden" name="action" value="start"/>
                          <input type="hidden" name="back" value="/employee"/>
                          <button type="submit" className={btn}>Start</button>
                        </form>
                      ) : t.status === "in_progress" ? (
                        <Link href={`/tasks/${t.id}`} className={quiet}>File report</Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-panel p-5 text-sm">
          <h2 className="font-medium">My account</h2>
          <dl className="mt-3 grid grid-cols-[8rem_1fr] gap-y-1.5">
            <dt className="text-muted">Name</dt><dd>{session.fullName}</dd>
            <dt className="text-muted">Email</dt><dd>{session.email}</dd>
            <dt className="text-muted">Role</dt><dd>{ROLE_LABEL[session.role] ?? session.role}</dd>
          </dl>
          <p className="mt-3 text-xs text-faint">Passwords are stored by Supabase Auth as salted bcrypt hashes; nobody, including administrators, can read them.</p>
        </div>
        <ChangePassword/>
      </section>
    </div>
  );
}
