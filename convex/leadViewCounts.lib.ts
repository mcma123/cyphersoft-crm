type LeadViewCountFilter = {
  column: string;
  value: string;
};

type LeadCountRecord = Record<string, unknown>;

function normalizeSearchValue(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase();
}

// Mirrors the exact-value filters of leads.listLeadsPage on stored `crm_leads` documents.
export function matchesLeadExactFilter(lead: LeadCountRecord, filter: LeadViewCountFilter) {
  const value = filter.value.trim();
  switch (filter.column) {
    case "leadOwner":
      return lead.leadOwner === value || lead.ownerName === value;
    case "leadSource":
      return lead.leadSource === value || lead.source === value;
    case "leadStatus":
      return lead.leadStatus === value || lead.status === value;
    case "annualRevenue": {
      const numericValue = Number(value);
      return lead.annualRevenue === numericValue || lead.value === numericValue;
    }
    // Set on the record by the caller from leadProbabilityMap (it lives on the opportunity).
    case "probability":
      return typeof lead.probability === "number" && lead.probability === Number(value);
    // The lead's own tag, or a tag on one of its tasks (follow-up batches); the caller attaches
    // `followUpTags` from leadTaskTagsMap when filtering by tag.
    case "tag":
      return (
        lead.tag === value ||
        (Array.isArray(lead.followUpTags) && (lead.followUpTags as unknown[]).includes(value))
      );
    // The lead's own Region (state), else its organization's; the caller attaches `organizationRegion`.
    // Case-insensitive, like region.lib.ts sameRegion (this file stays import-free).
    case "region": {
      const own = typeof lead.state === "string" ? lead.state.trim() : "";
      const organization = typeof lead.organizationRegion === "string" ? lead.organizationRegion.trim() : "";
      return (own || organization).toLowerCase() === value.toLowerCase();
    }
    // Also set by the caller (leadNextFollowUpMap); "none" means no open follow-up.
    case "nextFollowUp": {
      const next = typeof lead.nextFollowUp === "string" ? lead.nextFollowUp : "";
      return value === "none" ? !next : next === value;
    }
    // Set on the record by the caller from loadLeadEmailFollowUps (leadEmailFollowUp.lib.ts).
    case "emailFollowUp":
      return typeof lead.emailFollowUp === "string" && lead.emailFollowUp === value;
    // Set on the record by the caller from loadLeadWhatsAppFollowUps (leadWhatsAppFollowUp.lib.ts).
    case "whatsAppFollowUp":
      return typeof lead.whatsAppFollowUp === "string" && lead.whatsAppFollowUp === value;
    case "numberOfTimesContacted":
    case "leadConversionTime":
    case "overallSalesDuration":
      return lead[filter.column] === Number(value);
    case "rating": {
      const numericValue = Number(value);
      return Number.isFinite(numericValue)
        ? lead.rating === value || lead.score === numericValue
        : lead.rating === value;
    }
    // Any of the lead's products (`productsInterested`, else the legacy single value); case-insensitive
    // like leadProductInterest.lib.ts leadHasProductInterest (this file stays import-free).
    case "productInterested": {
      const list = Array.isArray(lead.productsInterested) && lead.productsInterested.length
        ? (lead.productsInterested as unknown[])
        : [lead.productInterested];
      const key = normalizeSearchValue(value).replace(/\s+/g, " ");
      return list.some((item) => normalizeSearchValue(item).replace(/\s+/g, " ") === key);
    }
    default:
      return lead[filter.column] === value;
  }
}

function matchesSearch(lead: LeadCountRecord, search: string) {
  const needle = normalizeSearchValue(search);
  if (!needle) return true;

  const firstName = String(lead.firstName ?? "");
  const lastName = String(lead.lastName ?? "");
  const values = [
    firstName,
    lastName,
    `${firstName} ${lastName}`,
    lead.contactName,
    lead.name,
    lead.company,
    lead.email,
    lead.phone,
    lead.mobile,
    lead.leadOwner,
    lead.ownerName,
    lead.leadSource,
    lead.source,
    lead.leadStatus,
    lead.status,
  ];
  return values.some((value) => normalizeSearchValue(value).includes(needle));
}

export function countLeadsForView(
  leads: readonly LeadCountRecord[],
  filters: readonly LeadViewCountFilter[],
  search: string,
  // The view's Sort menu period, resolved by the server on the sort's date (addedPeriod.lib.ts isRecordInPeriod).
  inPeriod: (lead: LeadCountRecord) => boolean = () => true,
) {
  return leads.filter(
    (lead) =>
      !lead.archivedAt &&
      inPeriod(lead) &&
      matchesEachFilterColumn(filters, (filter) => matchesLeadExactFilter(lead, filter)) &&
      matchesSearch(lead, search),
  ).length;
}

/**
 * Every column must match; a repeated column (only Region may repeat) matches when any of its
 * values does. Same rule as matchesFilterGroups in region.lib.ts (this file stays import-free).
 */
export function matchesEachFilterColumn<F extends { column: string }>(
  filters: readonly F[],
  matchOne: (filter: F) => boolean,
) {
  const columns = new Set(filters.map((filter) => filter.column));
  return Array.from(columns).every((column) =>
    filters.some((filter) => filter.column === column && matchOne(filter)),
  );
}
