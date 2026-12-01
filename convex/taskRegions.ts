import type { Doc, TableNames } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { resolveRegion } from "./region.lib";

type RegionTask = { linkedEntityType: string; linkedEntityId: string | null };

/** Linked records by id: one read each for small sets, the whole table for large ones. */
async function loadByIds<T extends "crm_leads" | "crm_deals" | "crm_contacts" | "crm_demos">(
  ctx: QueryCtx,
  table: T,
  ids: Iterable<string>,
): Promise<Map<string, Doc<T>>> {
  const unique = Array.from(new Set(ids)).filter(Boolean);
  const byId = new Map<string, Doc<T>>();
  if (!unique.length) return byId;
  if (unique.length > 200) {
    for (const document of await ctx.db.query(table as TableNames).collect()) {
      byId.set(String(document._id), document as unknown as Doc<T>);
    }
    return byId;
  }
  for (const id of unique) {
    const normalized = ctx.db.normalizeId(table, id);
    const document = normalized ? await ctx.db.get(normalized) : null;
    if (document) byId.set(id, document as unknown as Doc<T>);
  }
  return byId;
}

/**
 * Region of the record each task is linked to (lead Region / contact province, else the organization's;
 * deals use their lead, demos their organization). Account, calendar, and internal tasks have none.
 * Returns a function from a task to its region ("" when none).
 */
export async function loadTaskRegions(ctx: QueryCtx, tasks: readonly RegionTask[]) {
  const idsOf = (type: string) =>
    tasks.filter((task) => task.linkedEntityType === type && task.linkedEntityId).map((task) => task.linkedEntityId!);
  const [organizations, deals, contacts, demos] = await Promise.all([
    ctx.db.query("crm_organizations").collect(),
    loadByIds(ctx, "crm_deals", idsOf("deal")),
    loadByIds(ctx, "crm_contacts", idsOf("contact")),
    loadByIds(ctx, "crm_demos", idsOf("demo")),
  ]);
  const leads = await loadByIds(ctx, "crm_leads", [
    ...idsOf("lead"),
    ...Array.from(deals.values()).flatMap((deal) => (deal.sourceLeadId ? [String(deal.sourceLeadId)] : [])),
  ]);
  const organizationRegion = new Map(organizations.map((organization) => [String(organization._id), organization.region?.trim() ?? ""]));
  const regionOfOrganization = (id: string | null | undefined) => (id ? organizationRegion.get(String(id)) : undefined);
  const leadRegion = (lead: Doc<"crm_leads"> | undefined) =>
    lead ? resolveRegion(lead.state, regionOfOrganization(lead.organizationId)) : "";

  return (task: RegionTask) => {
    const id = task.linkedEntityId ?? "";
    switch (task.linkedEntityType) {
      case "organization":
        return regionOfOrganization(id) ?? "";
      case "lead":
        return leadRegion(leads.get(id));
      case "deal": {
        const deal = deals.get(id);
        if (!deal) return "";
        const lead = deal.sourceLeadId ? leads.get(String(deal.sourceLeadId)) : undefined;
        return resolveRegion(lead?.state, regionOfOrganization(deal.organizationId ?? lead?.organizationId));
      }
      case "contact": {
        const contact = contacts.get(id);
        return contact ? resolveRegion(contact.mailingStateProvince, regionOfOrganization(contact.organizationId)) : "";
      }
      case "demo": {
        const demo = demos.get(id);
        return demo ? regionOfOrganization(demo.organizationId) ?? "" : "";
      }
      default:
        return "";
    }
  };
}
