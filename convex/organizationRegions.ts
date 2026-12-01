import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

/**
 * Region of each linked organization, keyed by organization id. Reads the organizations one by one for small sets
 * and the whole table for large ones (list filters over every lead or deal).
 */
export async function loadOrganizationRegions(
  ctx: QueryCtx | MutationCtx,
  organizationIds: Iterable<Id<"crm_organizations"> | null | undefined>,
) {
  const ids = Array.from(new Set(Array.from(organizationIds).filter((id): id is Id<"crm_organizations"> => Boolean(id))));
  const regions = new Map<string, string>();
  if (!ids.length) return regions;
  const organizations =
    ids.length > 200
      ? await ctx.db.query("crm_organizations").collect()
      : (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter((organization) => organization !== null);
  for (const organization of organizations) {
    if (organization.region?.trim()) regions.set(String(organization._id), organization.region.trim());
  }
  return regions;
}

/** Region of every organization (for list queries that already read every lead or deal). */
export async function allOrganizationRegions(ctx: QueryCtx | MutationCtx) {
  const regions = new Map<string, string>();
  for (const organization of await ctx.db.query("crm_organizations").collect()) {
    if (organization.region?.trim()) regions.set(String(organization._id), organization.region.trim());
  }
  return regions;
}
