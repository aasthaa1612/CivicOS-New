import Link from "next/link";
import { AlertTriangle, CheckCircle2, Hammer, Inbox, Plus, ShieldCheck } from "lucide-react";
import { KpiCard } from "@/components/dashboard/panels";
import { SeverityBadge } from "@/components/complaints/badges";
import { ErrorNote } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { when } from "@/lib/complaints";
import { ROLE_LABEL } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createTask } from "../tasks/actions";
import { workAction } from "./actions";

export const metadata = { title: "Work" };

// one pipeline for both kinds of work
const STAGES = [
  ["open", "All open"], ["to_assign", "To assign"], ["to_start", "Assigned"], ["in_progress", "In progress"],
  ["verify", "Awaiting verification"], ["done", "Done"], ["all", "Everything"],
];
const STAGE_LABEL = { to_assign: "To assign", to_start: "Assigned", in_progress: "In progress", verify: "Awaiting verification", done: "Done", cancelled: "Cancelled" };
const STAGE_TONE = {
  to_assign: "border-warn/40 bg-warn/10 text-warn", to_start: "border-accent/30 bg-accent-soft text-accent",
  in_progress: "border-accent/50 bg-accent/15 text-ink", verify: "border-[#9acd32]/50 bg-[#9acd32]/10 text-[#9acd32]",
  done: "border-line text-muted", cancelled: "border-line text-faint",
};
const SOURCE_TONE = { "Resident complaint": "text-[#f08c65]", "Water alert": "text-[#5aa9e6]", Recommendation: "text-[#b48ce6]", "From a complaint": "text-[#f08c65]", "Staff-created": "text-muted" };
const DONE = { assign: "Assigned.", start: "Marked in progress.", resolve: "Marked resolved; waiting for verification.", verify: "Verified and closed.",
  complete: "Work order completed.", cancel: "Work order cancelled.", reopen: "Reopened." };

const btn = "rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink hover:brightness-110";
const quiet = "rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-raised";
const sel = "w-36 rounded-lg border border-line bg-raised px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none";
const input = "w-full rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none";

function complaintStage(s) {
  return s === "submitted" || s === "classified" ? "to_assign" : s === "assigned" ? "to_start" : s === "in_progress" ? "in_progress" : s === "resolved" ? "verify" : "done";
}
function taskStage(t) {
  return t.status === "open" ? (t.assignee_id ? "to_start" : "to_assign") : t.status === "in_progress" ? "in_progress" : t.status === "cancelled" ? "cancelled" : "done";
}
// read once per page load, to mark overdue items
function currentTime() {
  return new Date().getTime();
}
const RANK = { critical: 0, high: 1, medium: 2, low: 3 };
const STAGE_RANK = { verify: 0, to_assign: 1, in_progress: 2, to_start: 3, done: 4, cancelled: 5 };

/** Work: resident complaints and internal work orders (inspections, repairs) in one list, with one set of actions. */
export default async function WorkPage({ searchParams }) {
  const session = await requireSession();
  const sp = await searchParams;
  const stage = STAGES.some(([k]) => k === sp.stage) ? sp.stage : "open";
  const type = ["complaint", "task"].includes(sp.type) ? sp.type : "all";
  const who = typeof sp.who === "string" ? sp.who : "all";
  const supabase = await createClient();

  const [cRes, tRes, staffRes, zonesRes, catRes] = await Promise.all([
    supabase.from("complaints").select("id, reference, status, severity, description, created_at, assignee_id, zone_id, category_id, expected_days, duplicate_of")
      .order("created_at", { ascending: false }).limit(500),
    supabase.from("work_tasks").select("id, reference, kind, title, description, priority, status, assignee_id, zone_id, due_at, created_at, recommendation_id, anomaly_id, complaint_id")
      .order("created_at", { ascending: false }).limit(500),
    supabase.from("users").select("id, full_name, role").in("role", ["city_admin", "dept_officer", "field_worker"])
      .eq("is_active", true).eq("organization_id", session.orgId).order("full_name"),
    supabase.from("city_zones").select("id, code"),
    supabase.from("complaint_categories").select("id, name"),
  ]);
  const staff = staffRes.data ?? [];
  const nameOf = Object.fromEntries(staff.map((u) => [u.id, u.full_name]));
  const ward = Object.fromEntries((zonesRes.data ?? []).map((z) => [z.id, z.code]));
  const cat = Object.fromEntries((catRes.data ?? []).map((c) => [c.id, c.name]));
  const now = currentTime();

  const items = [
    ...(cRes.data ?? []).map((c) => {
      const st = complaintStage(c.status);
      const due = c.expected_days ? new Date(c.created_at).getTime() + c.expected_days * 86400000 : null;
      return { kind: "complaint", id: c.id, ref: c.reference, href: `/complaints/${c.id}`, title: cat[c.category_id] ?? "Uncategorised complaint", categoryId: c.category_id,
        detail: c.description, source: "Resident complaint", priority: c.severity, stage: st, assignee: c.assignee_id,
        ward: ward[c.zone_id], created: c.created_at, overdue: due != null && due < now && ["to_assign", "to_start", "in_progress"].includes(st),
        duplicate: Boolean(c.duplicate_of) };
    }),
    ...(tRes.data ?? []).map((t) => {
      const st = taskStage(t);
      return { kind: "task", id: t.id, ref: t.reference, href: `/tasks/${t.id}`, title: t.title, detail: t.description ?? "",
        source: t.anomaly_id ? "Water alert" : t.recommendation_id ? "Recommendation" : t.complaint_id ? "From a complaint" : "Staff-created",
        kindLabel: t.kind, priority: t.priority, stage: st, assignee: t.assignee_id, ward: ward[t.zone_id], created: t.created_at,
        overdue: t.due_at != null && new Date(t.due_at).getTime() < now && ["to_assign", "to_start", "in_progress"].includes(st), due: t.due_at };
    }),
  ];

  const inType = items.filter((i) => type === "all" || i.kind === type)
    .filter((i) => who === "all" || (who === "me" ? i.assignee === session.userId : who === "none" ? !i.assignee : i.assignee === who));
  const count = (k) => inType.filter((i) => k === "all" || (k === "open" ? !["done", "cancelled"].includes(i.stage) : k === "done" ? ["done", "cancelled"].includes(i.stage) : i.stage === k)).length;
  const rows = inType.filter((i) => stage === "all" || (stage === "open" ? !["done", "cancelled"].includes(i.stage) : stage === "done" ? ["done", "cancelled"].includes(i.stage) : i.stage === stage))
    .sort((a, b) => (STAGE_RANK[a.stage] - STAGE_RANK[b.stage]) || (Number(b.overdue) - Number(a.overdue)) || ((RANK[a.priority] ?? 9) - (RANK[b.priority] ?? 9)) || (a.created < b.created ? -1 : 1));

  const qs = (over) => {
    const p = new URLSearchParams({ stage, type, who, ...over });
    for (const [k, v] of [...p.entries()]) if ((k === "stage" && v === "open") || ((k === "type" || k === "who") && v === "all")) p.delete(k);
    const s = p.toString();
    return s ? `/work?${s}` : "/work";
  };
  const back = qs({});
  const showNew = sp.new === "1";
  const officer = session.role === "city_admin" || session.role === "dept_officer" || session.role === "super_admin";
  const k = {
    toAssign: items.filter((i) => i.stage === "to_assign").length,
    inProgress: items.filter((i) => i.stage === "in_progress").length,
    verify: items.filter((i) => i.stage === "verify").length,
    overdue: items.filter((i) => i.overdue).length,
    done: items.filter((i) => i.stage === "done").length,
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Work</h1>
          <p className="mt-1 text-sm text-muted">
            Resident complaints and internal work orders (inspections and repairs from water alerts, recommendations or staff) in one list.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/complaints/new" className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink hover:bg-raised">
            <Plus className="size-4" aria-hidden="true"/> Log a complaint
          </Link>
          {officer && !showNew ? (<Link href={`${back}${back.includes("?") ? "&" : "?"}new=1`} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-ink hover:brightness-110">
            <Plus className="size-4" aria-hidden="true"/> New work order
          </Link>) : null}
        </div>
      </div>

      {officer && showNew ? (
        <section id="new-work-order" className="rounded-xl border border-accent/40 bg-panel p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium">New work order</h2>
            <Link href={back} className="text-xs text-muted hover:text-ink">Cancel</Link>
          </div>
          <p className="mt-1 text-xs text-muted">An internal job no resident reported: an inspection, a repair or a collection. Residents never see work orders.</p>
          <form action={createTask} className="mt-4 grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="back" value="/work"/>
            <label className="block text-xs text-muted sm:col-span-2">Title<input name="title" required className={`mt-1 ${input}`} placeholder="For example: inspect the drain outside the market"/></label>
            <label className="block text-xs text-muted sm:col-span-2">Details<textarea name="description" rows={2} className={`mt-1 ${input}`}/></label>
            <label className="block text-xs text-muted">Kind
              <select name="kind" defaultValue="inspection" className={`mt-1 ${input}`}>
                <option value="inspection">Inspection</option><option value="repair">Repair</option><option value="collection">Collection</option><option value="other">Other</option>
              </select>
            </label>
            <label className="block text-xs text-muted">Priority
              <select name="priority" defaultValue="medium" className={`mt-1 ${input}`}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option>
              </select>
            </label>
            <label className="block text-xs text-muted">Assign to
              <select name="assignee" defaultValue="" className={`mt-1 ${input}`}>
                <option value="">Nobody yet</option>
                {staff.map((u) => <option key={u.id} value={u.id}>{u.full_name} · {ROLE_LABEL[u.role] ?? u.role}</option>)}
              </select>
            </label>
            <label className="block text-xs text-muted">Due (optional)<input name="due" type="datetime-local" className={`mt-1 ${input}`}/></label>
            <button type="submit" className="inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 sm:col-span-2">Create work order</button>
          </form>
        </section>
      ) : null}

      {sp.done && DONE[sp.done] ? <p role="status" className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-ink">{DONE[sp.done]}</p> : null}
      <ErrorNote message={typeof sp.error === "string" ? sp.error : cRes.error?.message ?? tRes.error?.message}/>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard icon={Inbox} label="To assign" value={String(k.toAssign)} note="New complaints and unassigned orders"/>
        <KpiCard icon={Hammer} label="In progress" value={String(k.inProgress)} note="Being worked on"/>
        <KpiCard icon={ShieldCheck} label="Awaiting verification" value={String(k.verify)} note="Resolved complaints to check"/>
        <KpiCard icon={AlertTriangle} label="Overdue" value={String(k.overdue)} note="Past the usual time or due date"/>
        <KpiCard icon={CheckCircle2} label="Done" value={String(k.done)} note="Closed complaints and completed orders"/>
      </div>
      {staff.filter((u) => u.role !== "city_admin").length === 0 ? (<p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink">
          You have no employees yet, so work can only be assigned to administrators. <Link href="/employees" className="text-accent hover:underline">Add employees</Link>.
        </p>) : null}

      <div className="space-y-3">
        <nav aria-label="Stage" className="flex flex-wrap gap-2 text-sm">
          {STAGES.map(([key, label]) => (
            <Link key={key} href={qs({ stage: key })} aria-current={stage === key ? "page" : undefined}
              className={`rounded-lg border px-3 py-1.5 ${stage === key ? "border-accent/50 bg-raised text-ink" : "border-line text-muted hover:text-ink"}`}>
              {label} <span className="tabular-nums text-faint">{count(key)}</span>
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-muted">Show</span>
          {[["all", "Everything"], ["complaint", "Complaints"], ["task", "Work orders"]].map(([key, label]) => (
            <Link key={key} href={qs({ type: key })} className={`rounded-full border px-3 py-1 text-xs ${type === key ? "border-accent/50 bg-raised text-ink" : "border-line text-muted hover:text-ink"}`}>{label}</Link>
          ))}
          <span className="ml-3 text-xs text-muted">Assigned to</span>
          {[["all", "Anyone"], ["me", "Me"], ["none", "Nobody"]].map(([key, label]) => (
            <Link key={key} href={qs({ who: key })} className={`rounded-full border px-3 py-1 text-xs ${who === key ? "border-accent/50 bg-raised text-ink" : "border-line text-muted hover:text-ink"}`}>{label}</Link>
          ))}
          {staff.filter((u) => u.id !== session.userId).slice(0, 8).map((u) => (
            <Link key={u.id} href={qs({ who: u.id })} className={`rounded-full border px-3 py-1 text-xs ${who === u.id ? "border-accent/50 bg-raised text-ink" : "border-line text-muted hover:text-ink"}`}>{u.full_name}</Link>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-line bg-panel p-10 text-center text-sm text-muted">Nothing here.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-panel">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>{["Item", "What", "Ward", "Priority", "Stage", "Assigned to", "Created", "Action"].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((i) => (
                <tr key={`${i.kind}-${i.id}`} className="align-top hover:bg-raised/40">
                  <td className="px-4 py-3">
                    <Link href={i.href} className="font-mono text-xs text-accent hover:underline">{i.ref}</Link>
                    <span className={`mt-1 block text-[11px] font-medium ${SOURCE_TONE[i.source] ?? "text-muted"}`}>{i.kind === "task" ? `Work order · ${i.source}` : i.source}</span>
                  </td>
                  <td className="max-w-sm px-4 py-3">
                    <span className="block text-ink">{i.title}</span>
                    <span className="block truncate text-xs text-muted">{i.kind === "task" ? `${i.kindLabel}${i.detail ? ` · ${i.detail}` : ""}` : i.detail}</span>
                    {i.duplicate ? <span className="block text-[11px] text-warn">Possible duplicate</span> : null}
                  </td>
                  <td className="px-4 py-3 text-muted">{i.ward ?? "—"}</td>
                  <td className="px-4 py-3"><SeverityBadge severity={i.priority}/></td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${STAGE_TONE[i.stage]}`}>{STAGE_LABEL[i.stage]}</span>
                    {i.overdue ? <span className="mt-1 block text-[11px] font-medium text-danger">Overdue</span> : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">{i.assignee ? nameOf[i.assignee] ?? "Staff member" : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{when(i.created)}{i.due ? <span className="block text-faint">due {when(i.due)}</span> : null}</td>
                  <td className="px-4 py-3"><Actions item={i} staff={staff} categories={catRes.data ?? []} back={back} officer={officer} me={session.userId}/></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

    </div>
  );
}

function Step({ item, action, label, back, primary = true }) {
  return (
    <form action={workAction}>
      <input type="hidden" name="kind" value={item.kind}/><input type="hidden" name="id" value={item.id}/>
      <input type="hidden" name="action" value={action}/><input type="hidden" name="back" value={back}/>
      <button type="submit" className={primary ? btn : quiet}>{label}</button>
    </form>
  );
}

function Actions({ item, staff, categories, back, officer, me }) {
  const mine = item.assignee === me;
  const people = staff.map((u) => <option key={u.id} value={u.id}>{u.full_name} · {ROLE_LABEL[u.role] ?? u.role}</option>);
  // complaints: the one place to review (category, priority) and assign; work orders just need a person
  const review = officer && item.kind === "complaint" && (item.stage === "to_assign" || item.stage === "to_start") ? (
    <details className="group w-64">
      <summary className={`${item.stage === "to_assign" ? btn : quiet} cursor-pointer list-none text-center`}>{item.stage === "to_assign" ? "Review & assign" : "Reassign…"}</summary>
      <form action={workAction} className="mt-2 space-y-2 rounded-lg border border-line bg-raised/60 p-2.5">
        <input type="hidden" name="kind" value="complaint"/><input type="hidden" name="id" value={item.id}/>
        <input type="hidden" name="action" value="assign"/><input type="hidden" name="back" value={back}/>
        <label className="block text-[11px] text-muted">Category
          <select name="category" defaultValue={item.categoryId ?? ""} className={`mt-0.5 w-full ${sel}`}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block text-[11px] text-muted">Priority
          <select name="severity" defaultValue={item.priority} className={`mt-0.5 w-full ${sel}`}>
            {["low", "medium", "high", "critical"].map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}
          </select>
        </label>
        <label className="block text-[11px] text-muted">Assign to
          <select name="assignee" required defaultValue={item.assignee ?? ""} className={`mt-0.5 w-full ${sel}`}>
            <option value="" disabled>Choose…</option>{people}
          </select>
        </label>
        <input name="note" placeholder="Note (optional)" className={`w-full ${sel}`}/>
        <button type="submit" className={`w-full ${btn}`}>Confirm and assign</button>
      </form>
    </details>
  ) : null;
  const assign = officer && item.kind === "task" && (item.stage === "to_assign" || item.stage === "to_start") ? (
    <form action={workAction} className="flex items-center gap-1.5">
      <input type="hidden" name="kind" value={item.kind}/><input type="hidden" name="id" value={item.id}/>
      <input type="hidden" name="action" value="assign"/><input type="hidden" name="back" value={back}/>
      <select name="assignee" required defaultValue="" aria-label={`Assign ${item.ref}`} className={sel}>
        <option value="" disabled>{item.assignee ? "Reassign to…" : "Assign to…"}</option>
        {people}
      </select>
      <button type="submit" className={btn}>Assign</button>
    </form>
  ) : null;

  return (
    <div className="flex flex-col items-start gap-1.5">
      {review}
      {assign}
      {item.stage === "to_start" && (officer || mine) ? <Step item={item} action="start" label="Start work" back={back} primary={!assign && !review}/> : null}
      {item.stage === "in_progress" && (officer || mine) ? (item.kind === "complaint"
        ? <Step item={item} action="resolve" label="Mark resolved" back={back}/>
        : <div className="flex gap-1.5"><Step item={item} action="complete" label="Complete" back={back}/><Link href={item.href} className={quiet}>File report</Link></div>) : null}
      {item.stage === "verify" && officer ? (
        <div className="flex gap-1.5">
          <Step item={item} action="verify" label="Verify & close" back={back}/>
          <details className="w-56">
            <summary className={`${quiet} cursor-pointer list-none`}>Reopen…</summary>
            <form action={workAction} className="mt-2 space-y-2 rounded-lg border border-line bg-raised/60 p-2.5">
              <input type="hidden" name="kind" value="complaint"/><input type="hidden" name="id" value={item.id}/>
              <input type="hidden" name="action" value="reopen"/><input type="hidden" name="back" value={back}/>
              <textarea name="note" required rows={2} placeholder="Why it is being reopened" className={`w-full ${sel}`}/>
              <button type="submit" className={`w-full ${quiet}`}>Reopen</button>
            </form>
          </details>
        </div>
      ) : null}
      {item.stage === "verify" && !officer ? <span className="text-xs text-muted">Waiting for an officer</span> : null}
      {(item.stage === "done" || item.stage === "cancelled") && item.kind === "task" && officer ? <Step item={item} action="reopen" label="Reopen" back={back} primary={false}/> : null}
      {item.stage === "done" && item.kind === "complaint" ? <span className="text-xs text-muted">Closed</span> : null}
    </div>
  );
}
