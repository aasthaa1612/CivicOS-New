"use client";
import { Building2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

/** Residents choose which municipality they are looking at (dashboard) or reporting to (new complaint). */
export function MunicipalityPicker({ orgs, current, label = "Municipality" }) {
  const router = useRouter();
  const pathname = usePathname();
  if (!orgs?.length) return null;
  return (
    <label className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2">
      <Building2 className="size-4 text-accent" aria-hidden="true" />
      <span className="text-sm text-muted">{label}</span>
      <select
        value={current?.slug ?? ""}
        onChange={(e) => router.push(`${pathname}?org=${encodeURIComponent(e.target.value)}`)}
        className="rounded-lg border border-line bg-raised px-2 py-1.5 text-sm text-ink focus:border-accent focus:outline-none"
      >
        {orgs.map((o) => <option key={o.id} value={o.slug}>{o.name}</option>)}
      </select>
    </label>
  );
}

/** The municipality a resident is looking at: ?org=slug, else Mumbai BMC if present, else the first one. */
export function pickOrg(orgs, slug) {
  const list = orgs ?? [];
  return list.find((o) => o.slug === slug) ?? list.find((o) => /mumbai\s*bmc/i.test(o.name)) ?? list[0] ?? null;
}
