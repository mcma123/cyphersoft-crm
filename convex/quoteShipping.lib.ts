import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

/** Prefer the linked lead; older quotes may resolve one unambiguous organization/company lead. */
export async function getQuoteShipTo(
  ctx: Pick<QueryCtx, "db">,
  sourceDealId: Id<"crm_deals"> | undefined,
  name: string,
  organizationId?: Id<"crm_organizations">,
) {
  const lead = await resolveQuoteLead(ctx, sourceDealId, name, organizationId);
  if (!lead) return undefined;
  const addressLines = Array.from(new Set(
    [lead.streetAddress, lead.state]
      .flatMap((value) => (value ?? "").split(/\r?\n/))
      .map((line) => line.trim())
      .filter(Boolean),
  ));
  return { name, addressLines };
}

/**
 * The lead a quote belongs to: the linked deal's lead, otherwise exactly one lead for the organization or
 * matching the company name. Never picks between ambiguous leads or replaces a broken explicit link.
 */
export async function resolveQuoteLead(
  ctx: Pick<QueryCtx, "db">,
  sourceDealId: Id<"crm_deals"> | undefined,
  name: string,
  organizationId?: Id<"crm_organizations">,
) {
  let lead;
  if (sourceDealId) {
    const deal = await ctx.db.get(sourceDealId);
    if (!deal) return undefined;
    if (deal.sourceLeadId) {
      lead = await ctx.db.get(deal.sourceLeadId);
      // A broken explicit relationship must not silently select another lead.
      if (!lead) return undefined;
    }
  }
  if (!lead) {
    const companyKey = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
    const organizationLeads = organizationId
      ? await ctx.db.query("crm_leads").withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId)).collect()
      : [];
    if (organizationLeads.length === 1) {
      lead = organizationLeads[0];
    } else {
      // Include casing/spacing variants before deciding uniqueness, even if an exact match exists.
      const candidates = organizationLeads.length
        ? organizationLeads
        : await ctx.db.query("crm_leads").collect();
      const matching = candidates.filter((candidate) => companyKey(candidate.company) === companyKey(name));
      if (matching.length !== 1) return undefined;
      lead = matching[0];
    }
  }
  return lead ?? undefined;
}
