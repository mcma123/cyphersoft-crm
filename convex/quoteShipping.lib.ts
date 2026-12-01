import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

/** Prefer the linked lead; older quotes may resolve one unambiguous school/company lead. */
export async function getQuoteShipTo(
  ctx: Pick<QueryCtx, "db">,
  sourceDealId: Id<"crm_deals"> | undefined,
  name: string,
  schoolId?: Id<"crm_schools">,
) {
  const lead = await resolveQuoteLead(ctx, sourceDealId, name, schoolId);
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
 * The lead a quote belongs to: the linked deal's lead, otherwise exactly one lead for the school or
 * matching the company name. Never picks between ambiguous leads or replaces a broken explicit link.
 */
export async function resolveQuoteLead(
  ctx: Pick<QueryCtx, "db">,
  sourceDealId: Id<"crm_deals"> | undefined,
  name: string,
  schoolId?: Id<"crm_schools">,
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
    const schoolLeads = schoolId
      ? await ctx.db.query("crm_leads").withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId)).collect()
      : [];
    if (schoolLeads.length === 1) {
      lead = schoolLeads[0];
    } else {
      // Include casing/spacing variants before deciding uniqueness, even if an exact match exists.
      const candidates = schoolLeads.length
        ? schoolLeads
        : await ctx.db.query("crm_leads").collect();
      const matching = candidates.filter((candidate) => companyKey(candidate.company) === companyKey(name));
      if (matching.length !== 1) return undefined;
      lead = matching[0];
    }
  }
  return lead ?? undefined;
}
