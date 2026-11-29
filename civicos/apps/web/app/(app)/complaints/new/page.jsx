import "./page.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReportForm } from "@/components/complaints/report-form";
import { ErrorNote } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { submitComplaint } from "../actions";
import { MunicipalityPicker, pickOrg } from "@/components/municipality-picker";
export const metadata = { title: "Report a problem" };
export default async function NewComplaintPage({ searchParams }) {
    const session = await requireSession();
    if (session.role === "field_worker")
        redirect("/employee"); // field workers work on complaints; residents and officers file them
    const sp = await searchParams;
    const { error } = sp;
    const supabase = await createClient();
    // residents choose the municipality; staff report into their own
    const resident = session.role === "citizen";
    let orgs = null, org = null, categories = [], wards = [], zones = null;
    if (resident) {
        orgs = (await supabase.rpc("org_directory")).data ?? [];
        org = pickOrg(orgs, typeof sp.org === "string" ? sp.org : null);
        if (org) {
            const { data: form } = await supabase.rpc("complaint_form", { p_org: org.id });
            categories = form?.categories ?? []; wards = form?.wards ?? []; zones = form?.zones ?? null;
        }
    }
    else {
        const [c, w, map] = await Promise.all([
            supabase.from("complaint_categories").select("id, name").order("name"),
            supabase.from("city_zones").select("id, code, name").order("code"),
            supabase.rpc("map_data", { p_year: null, p_issue: null }),
        ]);
        categories = c.data ?? []; wards = w.data ?? []; zones = map.data?.zones ?? null;
    }
    return (<div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link href="/complaints" className="text-xs text-muted hover:text-ink">← {resident ? "My complaints" : "Complaints"}</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Report a problem</h1>
        <p className="mt-1 text-sm text-muted">
          {resident ? "Choose the municipality where the problem is. Your report goes to its staff, and you can follow it from My complaints."
            : "Your report goes to the municipal staff of this workspace. You can follow its progress afterwards."}
        </p>
      </div>
      {resident ? <MunicipalityPicker orgs={orgs} current={org} label="Report to"/> : null}
      <ErrorNote message={typeof error === "string" ? error : undefined}/>
      {resident && !org ? <p className="text-sm text-muted">No municipality is available yet.</p> : (<ReportForm key={org?.id ?? "own"} action={submitComplaint} categories={categories} wards={wards} zones={zones && zones.features?.length ? zones : null} org={resident ? org : null}/>)}
    </div>);
}
