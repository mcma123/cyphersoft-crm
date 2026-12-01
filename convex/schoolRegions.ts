import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

/**
 * Region of each linked school, keyed by school id. Reads the schools one by one for small sets
 * and the whole table for large ones (list filters over every lead or deal).
 */
export async function loadSchoolRegions(
  ctx: QueryCtx | MutationCtx,
  schoolIds: Iterable<Id<"crm_schools"> | null | undefined>,
) {
  const ids = Array.from(new Set(Array.from(schoolIds).filter((id): id is Id<"crm_schools"> => Boolean(id))));
  const regions = new Map<string, string>();
  if (!ids.length) return regions;
  const schools =
    ids.length > 200
      ? await ctx.db.query("crm_schools").collect()
      : (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter((school) => school !== null);
  for (const school of schools) {
    if (school.region?.trim()) regions.set(String(school._id), school.region.trim());
  }
  return regions;
}

/** Region of every school (for list queries that already read every lead or deal). */
export async function allSchoolRegions(ctx: QueryCtx | MutationCtx) {
  const regions = new Map<string, string>();
  for (const school of await ctx.db.query("crm_schools").collect()) {
    if (school.region?.trim()) regions.set(String(school._id), school.region.trim());
  }
  return regions;
}
