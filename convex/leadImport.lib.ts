export type CanonicalLeadStatus = "New" | "Working" | "Qualified" | "Disqualified" | "Converted";

type LeadIdentityInput = {
  firstName?: string;
  lastName?: string;
  name?: string;
  company?: string;
};

type ImportedLeadDisplayInput = LeadIdentityInput & {
  contactName?: string;
  email?: string;
  phone?: string;
  mobile?: string;
};

function normalizeIdentityText(value?: string) {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

type MergeableLead = {
  contactName?: string;
  title?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  source?: string;
  leadSource?: string;
  industry?: string;
  value?: number;
  annualRevenue?: number;
  description?: string;
  firstContactDate?: string;
  lastContactDate?: string;
  numberOfTimesContacted?: number;
  organizationType?: string;
  terms?: "Third term" | "Fourth term";
  streetAddress?: string;
  state?: string;
  dataSource?: string;
  leadConversionTime?: number;
  overallSalesDuration?: number;
  lossReason?: string;
  tag?: string;
  productInterested?: string;
};

export type SafeLeadImportPatch = Partial<MergeableLead>;

function normalizeLeadScore(value: number | undefined) {
  return Math.max(0, Math.min(100, Math.round(value ?? 70)));
}

function scoreForRating(value: string) {
  const normalized = value.trim().toLowerCase();
  const numeric = Number.parseFloat(normalized);
  if (Number.isFinite(numeric)) return normalizeLeadScore(numeric);
  if (["hot", "a", "excellent", "high"].includes(normalized)) return 90;
  if (["warm", "b", "good", "medium"].includes(normalized)) return 75;
  if (["cold", "c", "poor", "low"].includes(normalized)) return 40;
  return 70;
}

export function leadScoreForRatingAndStatus(rating: string, status: CanonicalLeadStatus) {
  const score = scoreForRating(rating);
  return status === "Qualified" ? Math.max(score, 75) : score;
}

export function leadPersonCompanyKey(input: LeadIdentityInput) {
  const personName = normalizeIdentityText(
    [input.firstName, input.lastName].filter(Boolean).join(" ") || input.name,
  );
  const company = normalizeIdentityText(input.company);
  return personName && company ? `${personName}|${company}` : "";
}

export function importedLeadHasIdentity(input: ImportedLeadDisplayInput) {
  return Boolean(
    [
      input.firstName,
      input.lastName,
      input.contactName,
      input.company,
      input.email,
      input.phone,
      input.mobile,
    ].some((value) => value?.trim()),
  );
}

export function importedLeadDisplayName(input: ImportedLeadDisplayInput) {
  const personName = [input.firstName, input.lastName].filter(Boolean).join(" ").trim();
  return (
    personName ||
    input.contactName?.trim() ||
    input.company?.trim() ||
    input.email?.trim() ||
    input.phone?.trim() ||
    input.mobile?.trim() ||
    "Unnamed lead"
  );
}

function normalizedText(value: string | undefined) {
  return value?.trim() ?? "";
}

export function safeLeadImportPatch(
  existing: MergeableLead,
  incoming: MergeableLead,
): SafeLeadImportPatch {
  const patch: SafeLeadImportPatch = {};
  const textFields = [
    "contactName",
    "title",
    "email",
    "phone",
    "mobile",
    "industry",
    "description",
    "firstContactDate",
    "lastContactDate",
    "organizationType",
    "streetAddress",
    "state",
    "dataSource",
    "lossReason",
    "tag",
    "productInterested",
  ] as const;

  for (const field of textFields) {
    const nextValue = normalizedText(incoming[field]);
    if (!normalizedText(existing[field]) && nextValue) {
      patch[field] = nextValue;
    }
  }

  if (!existing.terms && incoming.terms) {
    patch.terms = incoming.terms;
  }

  const existingSource = normalizedText(existing.leadSource) || normalizedText(existing.source);
  const incomingSource = normalizedText(incoming.leadSource) || normalizedText(incoming.source);
  if (
    (!existingSource || existingSource === "Other") &&
    incomingSource &&
    incomingSource !== "Other"
  ) {
    patch.source = incomingSource;
    patch.leadSource = incomingSource;
  }

  const existingRevenue = existing.annualRevenue ?? existing.value ?? 0;
  const incomingRevenue = incoming.annualRevenue ?? incoming.value ?? 0;
  if (existingRevenue <= 0 && incomingRevenue > 0) {
    patch.value = incomingRevenue;
    patch.annualRevenue = incomingRevenue;
  }

  if (existing.numberOfTimesContacted === undefined && (incoming.numberOfTimesContacted ?? 0) > 0) {
    patch.numberOfTimesContacted = incoming.numberOfTimesContacted;
  }

  for (const field of ["leadConversionTime", "overallSalesDuration"] as const) {
    if (existing[field] === undefined && incoming[field] !== undefined) {
      patch[field] = incoming[field];
    }
  }

  return patch;
}
