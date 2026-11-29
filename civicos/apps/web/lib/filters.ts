type Param = string | string[] | undefined;

export type Filters = { year: number | null; zone: string | null; issue: string | null };

export function parseFilters(params: Record<string, Param> | null | undefined = {}): Filters {
  const p = params || {};
  const one = (v: Param): string | undefined => (Array.isArray(v) ? v[0] : v);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const year = Number(one(p.year));
  const zone = one(p.zone);
  const issue = one(p.issue);

  return {
    year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null,
    zone: zone && UUID.test(zone) ? zone : null,
    issue: issue && issue.length <= 80 ? issue : null,
  };
}
