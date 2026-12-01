// Reports > Meta ads ROI (admin): leads, demos and wins per Meta ad, per salesperson, with Meta spend.
// Import-free so Convex functions, the browser and node tests share it.
//
// - Leads: Meta lead-form submissions that created a Lead (meta_lead_form_submissions outcome
//   "created"), grouped by the exact ad (adId). Repeat submissions by an existing Lead are counted
//   separately and never as new leads.
// - Demos: leads with a Completed demo linked through sourceLeadId or one of the lead's deals (the
//   same rule as the Reports Lead-to-demo KPI, reports.lib.ts buildDemoConversions).
// - Won: the lead has a Closed Won deal (sourceLeadId) or its primary opportunity is Closed Won.
//   Revenue is the value of those won deals.

export const UNATTRIBUTED_AD_KEY = "unattributed";

type Submission = {
  leadId?: string | null;
  outcome: string;
  submittedAt: string;
  adId?: string | null;
  adName?: string | null;
  campaignName?: string | null;
  campaign?: string | null;
};
type Lead = { _id: string; leadOwner?: string | null; ownerName?: string | null; primaryOpportunityId?: string | null };
type Deal = { _id: string; sourceLeadId?: string | null; status: string; value: number };
type Demo = { status: string; completedDate?: string | null; sourceLeadId?: string | null; sourceDealId?: string | null };

export type SalespersonConversion = { name: string; leads: number; demos: number; won: number };

export type MetaAdConversionRow = {
  key: string;
  adId: string | null;
  adName: string;
  campaignName: string;
  leads: number;
  repeatSubmissions: number;
  demos: number;
  won: number;
  revenue: number;
  salespeople: SalespersonConversion[];
};

export type MetaAdSpendRow = { adId: string; adName: string; campaignName: string; spend: number };

export type MetaAdRoiRow = MetaAdConversionRow & {
  spend: number | null;
  costPerLead: number | null;
  costPerDemo: number | null;
  costPerWin: number | null;
  /** Revenue ÷ spend (1 = broke even); null without spend. */
  roi: number | null;
};

/** Share as a 0–1 fraction; 0 when there is nothing to divide by. */
export function rate(part: number, whole: number) {
  return whole > 0 ? part / whole : 0;
}

function perUnit(spend: number | null, count: number) {
  return spend !== null && count > 0 ? spend / count : null;
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

export function buildMetaAdConversions(input: {
  /** Submissions in the reporting period. */
  submissions: readonly Submission[];
  leads: readonly Lead[];
  deals: readonly Deal[];
  demos: readonly Demo[];
}): { rows: MetaAdConversionRow[]; totals: MetaAdConversionRow } {
  const leadsById = new Map(input.leads.map((lead) => [String(lead._id), lead]));
  const dealsById = new Map(input.deals.map((deal) => [String(deal._id), deal]));

  const wonDealsByLead = new Map<string, Deal[]>();
  for (const deal of input.deals) {
    if (deal.status !== "Closed Won" || !deal.sourceLeadId) continue;
    const key = String(deal.sourceLeadId);
    wonDealsByLead.set(key, [...(wonDealsByLead.get(key) ?? []), deal]);
  }
  const wonRevenue = (leadId: string): number | null => {
    const won = [...(wonDealsByLead.get(leadId) ?? [])];
    const primaryId = leadsById.get(leadId)?.primaryOpportunityId;
    const primary = primaryId ? dealsById.get(String(primaryId)) : undefined;
    if (primary?.status === "Closed Won" && !won.some((deal) => deal._id === primary._id)) won.push(primary);
    return won.length ? won.reduce((sum, deal) => sum + (Number(deal.value) || 0), 0) : null;
  };

  const leadsWithDemo = new Set<string>();
  for (const demo of input.demos) {
    if (demo.status !== "Completed" || !demo.completedDate) continue;
    if (demo.sourceLeadId) leadsWithDemo.add(String(demo.sourceLeadId));
    const viaDeal = demo.sourceDealId ? dealsById.get(String(demo.sourceDealId))?.sourceLeadId : undefined;
    if (viaDeal) leadsWithDemo.add(String(viaDeal));
  }

  const rows = new Map<string, MetaAdConversionRow & { latest: string; people: Map<string, SalespersonConversion> }>();
  const rowFor = (submission: Submission) => {
    const adId = text(submission.adId);
    const key = adId || UNATTRIBUTED_AD_KEY;
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        adId: adId || null,
        adName: "",
        campaignName: "",
        leads: 0,
        repeatSubmissions: 0,
        demos: 0,
        won: 0,
        revenue: 0,
        salespeople: [],
        latest: "",
        people: new Map(),
      };
      rows.set(key, row);
    }
    // Ads can be renamed; show the name from the newest submission.
    if (submission.submittedAt >= row.latest) {
      row.latest = submission.submittedAt;
      row.adName = text(submission.adName) || row.adName;
      row.campaignName = text(submission.campaignName) || text(submission.campaign) || row.campaignName;
    }
    return row;
  };

  const counted = new Set<string>();
  for (const submission of input.submissions) {
    if (submission.outcome === "duplicate") {
      rowFor(submission).repeatSubmissions += 1;
      continue;
    }
    if (submission.outcome !== "created" || !submission.leadId) continue;
    const leadId = String(submission.leadId);
    if (counted.has(leadId)) continue;
    counted.add(leadId);
    const row = rowFor(submission);
    const lead = leadsById.get(leadId);
    const owner = text(lead?.leadOwner) || text(lead?.ownerName) || "Unassigned";
    const person = row.people.get(owner) ?? { name: owner, leads: 0, demos: 0, won: 0 };
    row.people.set(owner, person);
    row.leads += 1;
    person.leads += 1;
    if (leadsWithDemo.has(leadId)) {
      row.demos += 1;
      person.demos += 1;
    }
    const revenue = wonRevenue(leadId);
    if (revenue !== null) {
      row.won += 1;
      person.won += 1;
      row.revenue += revenue;
    }
  }

  const finished: MetaAdConversionRow[] = [...rows.values()].map(({ latest: _latest, people, ...row }) => ({
    ...row,
    adName: row.adName || row.campaignName || (row.adId ? `Ad ${row.adId}` : "Not linked to an ad"),
    salespeople: [...people.values()].sort((left, right) => right.leads - left.leads || left.name.localeCompare(right.name)),
  }));
  finished.sort((left, right) => right.leads - left.leads || left.adName.localeCompare(right.adName));
  return { rows: finished, totals: totalRow(finished) };
}

function totalRow(rows: readonly MetaAdConversionRow[]): MetaAdConversionRow {
  const people = new Map<string, SalespersonConversion>();
  for (const row of rows) {
    for (const person of row.salespeople) {
      const total = people.get(person.name) ?? { name: person.name, leads: 0, demos: 0, won: 0 };
      total.leads += person.leads;
      total.demos += person.demos;
      total.won += person.won;
      people.set(person.name, total);
    }
  }
  const sum = (key: "leads" | "repeatSubmissions" | "demos" | "won" | "revenue") =>
    rows.reduce((total, row) => total + row[key], 0);
  return {
    key: "total",
    adId: null,
    adName: "All Meta ads",
    campaignName: "",
    leads: sum("leads"),
    repeatSubmissions: sum("repeatSubmissions"),
    demos: sum("demos"),
    won: sum("won"),
    revenue: sum("revenue"),
    salespeople: [...people.values()].sort((left, right) => right.leads - left.leads || left.name.localeCompare(right.name)),
  };
}

function withSpend(row: MetaAdConversionRow, spend: number | null): MetaAdRoiRow {
  return {
    ...row,
    spend,
    costPerLead: perUnit(spend, row.leads),
    costPerDemo: perUnit(spend, row.demos),
    costPerWin: perUnit(spend, row.won),
    roi: spend !== null && spend > 0 ? row.revenue / spend : null,
  };
}

/**
 * Joins CRM conversions with Meta spend by ad id. Ads that spent money but brought no leads are added
 * as rows; `spendRows` null (Meta unavailable) leaves every spend figure null.
 */
export function mergeMetaAdSpend(
  conversions: { rows: readonly MetaAdConversionRow[]; totals: MetaAdConversionRow },
  spendRows: readonly MetaAdSpendRow[] | null,
): { rows: MetaAdRoiRow[]; totals: MetaAdRoiRow } {
  if (!spendRows) {
    return { rows: conversions.rows.map((row) => withSpend(row, null)), totals: withSpend(conversions.totals, null) };
  }
  const spendByAd = new Map<string, MetaAdSpendRow>();
  for (const row of spendRows) {
    const existing = spendByAd.get(row.adId);
    spendByAd.set(row.adId, existing ? { ...existing, spend: existing.spend + row.spend } : row);
  }
  const rows: MetaAdRoiRow[] = conversions.rows.map((row) => {
    const spend = row.adId ? spendByAd.get(row.adId) : undefined;
    return withSpend(row, row.adId ? (spend?.spend ?? 0) : null);
  });
  const seen = new Set(conversions.rows.map((row) => row.adId).filter(Boolean));
  for (const spend of spendByAd.values()) {
    if (seen.has(spend.adId) || spend.spend <= 0) continue;
    rows.push(
      withSpend(
        {
          key: spend.adId,
          adId: spend.adId,
          adName: spend.adName || `Ad ${spend.adId}`,
          campaignName: spend.campaignName,
          leads: 0,
          repeatSubmissions: 0,
          demos: 0,
          won: 0,
          revenue: 0,
          salespeople: [],
        },
        spend.spend,
      ),
    );
  }
  const totalSpend = [...spendByAd.values()].reduce((sum, row) => sum + row.spend, 0);
  return { rows, totals: withSpend(conversions.totals, totalSpend) };
}
