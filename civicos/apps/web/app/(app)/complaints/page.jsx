import "./page.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { SeverityBadge, StatusBadge } from "@/components/complaints/badges";
import { requireSession } from "@/lib/auth";
import { STATUS_LABEL, STATUSES, when } from "@/lib/complaints";
import { createClient } from "@/lib/supabase/server";
import { ErrorNote } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/permissions";
import { complaintAction } from "./actions";
export const metadata = { title: "Complaints" };
export default async function ComplaintsPage({ searchParams }) {
    const session = await requireSession();
    if (session.role === "field_worker")
        redirect("/employee");
    if (session.role !== "citizen")
        redirect("/work?type=complaint");
    const sp = await searchParams;
    const status = typeof sp.status === "string" && STATUSES.includes(sp.status) ? sp.status : null;
    const supabase = await createClient();
    const resident = session.role === "citizen";
    const { data, error } = await supabase.rpc(resident ? "my_complaints" : "complaint_list", { p_status: status });
    const d = data ?? { counts: {}, rows: [] };
    // officers assign straight from the list; the full review (category, priority) stays on each complaint's page
    const canAssign = session.role === "city_admin" || session.role === "dept_officer";
    const staffList = canAssign ? ((await supabase.from("users").select("id, full_name, role")
        .in("role", ["city_admin", "dept_officer", "field_worker"]).eq("is_active", true).eq("organization_id", session.orgId)
        .order("role", { ascending: false }).order("full_name")).data ?? []) : [];
    const employees = staffList.filter((u) => u.role !== "city_admin");
    const back = status ? `/complaints?status=${status}` : "/complaints";
    const DONE = { assign: "Complaint assigned. It now appears in that person's My work.", verify: "Resolution verified. The complaint is closed." };
    const total = Object.values(d.counts).reduce((a, n) => a + (n ?? 0), 0);
    const staff = session.role === "city_admin" || session.role === "dept_officer";
    const heading = session.role === "citizen" ? "My complaints" : session.role === "field_worker" ? "Assigned to me" : "Complaints";
    return (<div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
          <p className="mt-1 text-sm text-muted">
            {staff
            ? "Reports submitted through CivicOS. Suggested category and priority are advisory until you assign the complaint."
            : session.role === "citizen"
                ? "Every problem you have reported, in any municipality, and where each one stands."
                : "Complaints assigned to you. Start work, then mark them resolved."}
          </p>
        </div>
        {session.role !== "field_worker" ? (<Link href="/complaints/new" className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink hover:brightness-110">
          <Plus className="size-4" aria-hidden="true"/>
          Report a problem
        </Link>) : (<Link href="/employee" className="inline-flex items-center gap-2 rounded-lg border border-line px-4 py-2.5 text-sm text-ink hover:bg-raised">
          Open My work
        </Link>)}
      </div>

      {error ? <p className="rounded-xl border border-line bg-panel p-6 text-sm text-muted">The complaints query failed: {error.message}</p> : null}
      {sp.done && DONE[sp.done] ? <p role="status" className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-ink">{DONE[sp.done]}</p> : null}
      <ErrorNote message={typeof sp.error === "string" ? sp.error : undefined}/>
      {canAssign && employees.length === 0 ? (<p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink">
          You have no employees yet, so complaints can only be assigned to administrators. <Link href="/employees" className="text-accent hover:underline">Add employees</Link>.
        </p>) : null}

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        <Tab href="/complaints" active={!status} label="All" count={total}/>
        {STATUSES.filter((s) => s !== "submitted").map((s) => (<Tab key={s} href={`/complaints?status=${s}`} active={status === s} label={STATUS_LABEL[s]} count={d.counts[s] ?? 0}/>))}
      </nav>

      {d.rows.length === 0 ? (<div className="rounded-xl border border-line bg-panel p-10 text-center text-sm text-muted">
          {total === 0
                ? "No complaints yet. This list holds only complaints submitted through CivicOS; the published BMC complaint statistics are on the dashboard."
                : "No complaints with this status."}
        </div>) : (<div className="overflow-x-auto rounded-xl border border-line bg-panel">
          <table className={`w-full ${canAssign ? "min-w-[1040px]" : "min-w-[760px]"} text-left text-sm`}>
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Reference</th>
                <th className="px-4 py-2.5 font-medium">Problem</th>
                {resident ? <th className="px-4 py-2.5 font-medium">Municipality</th> : null}
                <th className="px-4 py-2.5 font-medium">Ward</th>
                <th className="px-4 py-2.5 font-medium">Priority</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Reported</th>
                {canAssign ? <th className="px-4 py-2.5 font-medium">Action</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.rows.map((r) => (<tr key={r.id} className="hover:bg-raised/40">
                  <td className="px-4 py-3 align-top">
                    <Link href={`/complaints/${r.id}`} className="font-mono text-xs text-accent hover:underline">{r.reference}</Link>
                    {r.is_duplicate ? <span className="mt-1 block text-[11px] text-warn">Possible duplicate</span> : null}
                  </td>
                  <td className="max-w-md px-4 py-3 align-top">
                    <span className="block text-ink">{r.category ?? "Uncategorised"}</span>
                    <span className="block truncate text-xs text-muted">{r.description}</span>
                  </td>
                  {resident ? <td className="px-4 py-3 align-top text-muted">{r.municipality}</td> : null}
                  <td className="px-4 py-3 align-top text-muted">{r.ward ?? "—"}</td>
                  <td className="px-4 py-3 align-top"><SeverityBadge severity={r.severity} provisional={resident ? false : !r.severity_confirmed}/></td>
                  <td className="px-4 py-3 align-top">
                    <StatusBadge status={r.status}/>
                    {r.assignee ? <span className="mt-1 block text-[11px] text-muted">{r.assignee}</span> : null}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 align-top text-xs text-muted">{when(r.created_at)}</td>
                  {canAssign ? (<td className="px-4 py-3 align-top">
                      {["submitted", "classified", "assigned"].includes(r.status) ? (<form action={complaintAction} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={r.id}/>
                          <input type="hidden" name="action" value="assign"/>
                          <input type="hidden" name="back" value={back}/>
                          <select name="assignee" required defaultValue="" aria-label={`Assign ${r.reference}`} className="w-40 rounded-lg border border-line bg-raised px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none">
                            <option value="" disabled>{r.status === "assigned" ? "Reassign to…" : "Choose…"}</option>
                            {staffList.map((u) => <option key={u.id} value={u.id}>{u.full_name} · {ROLE_LABEL[u.role] ?? u.role}</option>)}
                          </select>
                          <button type="submit" className="rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink hover:brightness-110">Assign</button>
                        </form>) : r.status === "resolved" ? (<div className="flex flex-wrap items-center gap-2">
                          <form action={complaintAction}>
                            <input type="hidden" name="id" value={r.id}/>
                            <input type="hidden" name="action" value="verify"/>
                            <input type="hidden" name="back" value={back}/>
                            <button type="submit" className="rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink hover:brightness-110">Verify &amp; close</button>
                          </form>
                          <Link href={`/complaints/${r.id}#reopen`} className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-raised">Reopen…</Link>
                        </div>) : r.status === "in_progress" ? <span className="text-xs text-muted">Being worked on</span>
                        : r.status === "verified" ? <span className="text-xs text-muted">Closed</span> : <span className="text-xs text-faint">—</span>}
                    </td>) : null}
                </tr>))}
            </tbody>
          </table>
        </div>)}
    </div>);
}
function Tab({ href, active, label, count }) {
    return (<Link href={href} aria-current={active ? "page" : undefined} className={`rounded-lg border px-3 py-1.5 ${active ? "border-accent/50 bg-raised text-ink" : "border-line text-muted hover:text-ink"}`}>
      {label} <span className="tabular-nums text-faint">{count}</span>
    </Link>);
}
