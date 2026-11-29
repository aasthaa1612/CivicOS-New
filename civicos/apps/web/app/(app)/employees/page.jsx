import Link from "next/link";
import { Briefcase, Inbox, UserPlus, Users } from "lucide-react";
import { KpiCard } from "@/components/dashboard/panels";
import { ErrorNote } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { when } from "@/lib/complaints";
import { ROLE_LABEL } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { addTeamMember, setMemberDepartment } from "../settings/actions";
import { PasswordField } from "@/components/password-field";

export const metadata = { title: "Employees" };

const input = "w-full rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none";

/** Administrators and officers: who is on the team and how much open work each person has; administrators add staff. */
export default async function EmployeesPage({ searchParams }) {
  const session = await requireSession();
  const sp = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("employee_overview");
  const d = data ?? { employees: [], unassigned: 0, departments: [] };
  const admin = session.role === "city_admin";
  const staff = d.employees.filter((e) => e.role !== "city_admin");
  const openTotal = d.employees.reduce((a, e) => a + (e.open ?? 0), 0);
  const tab = admin && sp.tab === "add" ? "add" : "team";
  const tabCls = (on) => `inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${on ? "border-accent/50 bg-raised text-ink" : "border-line text-muted hover:text-ink"}`;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Employees</h1>
        <p className="mt-1 text-sm text-muted">Your municipality&apos;s staff and their current workload. Complaints are assigned from each complaint&apos;s page.</p>
      </div>

      {sp.added ? <p role="status" className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-ink">{sp.added}</p> : null}
      <ErrorNote message={typeof sp.error === "string" ? sp.error : error?.message}/>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard icon={Users} label="Employees" value={String(staff.length)} note="Officers and field workers"/>
        <KpiCard icon={Briefcase} label="Open assignments" value={String(openTotal)} note="Assigned or in progress"/>
        <KpiCard icon={Inbox} label="Waiting to be assigned" value={String(d.unassigned ?? 0)} note={<Link href="/work?stage=to_assign" className="text-accent hover:underline">Assign them</Link>}/>
        <KpiCard icon={UserPlus} label="Departments" value={String(d.departments.length)} note="Officers can be limited to one"/>
      </div>

      <nav aria-label="Employees" className="flex gap-2">
        <Link href="/employees" aria-current={tab === "team" ? "page" : undefined} className={tabCls(tab === "team")}>
          <Users className="size-4" aria-hidden="true"/> Team <span className="tabular-nums text-faint">{d.employees.length}</span>
        </Link>
        {admin ? (<Link href="/employees?tab=add" aria-current={tab === "add" ? "page" : undefined} className={tabCls(tab === "add")}>
            <UserPlus className="size-4" aria-hidden="true"/> Add employee
          </Link>) : null}
      </nav>

      {tab === "team" && staff.length === 0 ? (
        <p className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-ink">
          There are no employees yet, so complaints can only be assigned to administrators. {admin ? <>Use <Link href="/employees?tab=add" className="text-accent hover:underline">Add employee</Link> to create the first one.</> : "Ask your City Administrator to add employees."}
        </p>
      ) : null}

      {tab === "team" ? (<div className="overflow-x-auto rounded-xl border border-line bg-panel">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
            <tr>{["Name", "Role", "Department", "Open", "In progress", "Resolved (30 days)", "Open tasks", "Joined"].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {d.employees.map((e) => (
              <tr key={e.id} className={e.active ? "" : "opacity-60"}>
                <td className="px-4 py-3"><span className="block text-ink">{e.name}</span><span className="block text-xs text-muted">{e.email}</span></td>
                <td className="px-4 py-3 text-muted">{ROLE_LABEL[e.role] ?? e.role}{e.active ? "" : " (inactive)"}</td>
                <td className="px-4 py-3 text-muted">
                  {admin && e.role !== "city_admin" ? (<form action={setMemberDepartment} className="flex items-center gap-1.5">
                      <input type="hidden" name="id" value={e.id}/><input type="hidden" name="back" value="/employees"/>
                      <select name="department" defaultValue={e.department_id ?? ""} aria-label={`Department of ${e.name}`} className="rounded border border-line bg-raised px-2 py-1 text-xs text-ink">
                        <option value="">No department</option>
                        {d.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                      <button type="submit" className="text-xs text-muted hover:text-ink">Save</button>
                    </form>) : (e.department ?? "—")}
                </td>
                <td className="px-4 py-3 tabular-nums">{e.open}</td>
                <td className="px-4 py-3 tabular-nums">{e.in_progress}</td>
                <td className="px-4 py-3 tabular-nums">{e.resolved_30d}</td>
                <td className="px-4 py-3 tabular-nums">{e.open_tasks}</td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{when(e.joined)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>) : null}

      {tab === "add" ? (
        <section className="rounded-xl border border-line bg-panel p-5">
          <h2 className="text-sm font-medium">Add employee</h2>
          <p className="mt-1 text-xs text-muted">
            They sign in at the normal sign-in page with this email and temporary password, land on <strong>My work</strong>, and can change the password there.
            Department officers review and assign complaints; field workers work on what is assigned to them.
          </p>
          <form action={addTeamMember} className="mt-4 grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="back" value="/employees"/>
            <input name="full_name" required placeholder="Full name" className={input}/>
            <input name="email" type="email" required placeholder="Email (Gmail, Outlook, … or .gov.in)" className={input}/>
            <div className="sm:row-span-2"><PasswordField label="" placeholder="Temporary password" compact/></div>
            <select name="role" required defaultValue="field_worker" className={input}>
              <option value="field_worker">Field worker</option>
              <option value="dept_officer">Department officer</option>
            </select>
            <select name="department" defaultValue="" className={input}>
              <option value="">No department (sees all)</option>
              {d.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button type="submit" className="inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110">Add employee</button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
