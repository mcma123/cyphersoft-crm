// Pure rules for turning Meta lead ad form submissions (Graph API `/{ad-id}/leads`) into CRM Leads.
// Import-free (type-only imports) so node tests can load it directly.
import type { LeadFormSubmission, MetaSubmissionAd } from "./googleLeadForms.lib";

export const META_LEAD_FORM_SOURCE = "Meta";
export const META_LEAD_FORM_DATA_SOURCE = "Meta lead form";
// The first sync looks back 30 days; later syncs re-read 2 days before the newest one (deduped by id).
export const META_LEAD_LOOKBACK_DAYS = 30;
export const META_LEAD_OVERLAP_DAYS = 2;
// Permissions Meta requires before it returns lead form answers.
export const META_LEAD_SCOPES = ["leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_ads"] as const;
// Ads that can still have (recent) leads; deleted and archived ads are skipped.
export const META_LEAD_AD_STATUSES = ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "IN_PROCESS", "WITH_ISSUES"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

type Json = Record<string, any>;

export type MetaAdInfo = { id: string; name: string; campaignName: string };

function clean(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function humanize(name: string) {
  return name.replace(/[_-]+/g, " ").trim().replace(/^\w/, (c) => c.toUpperCase());
}

// Acronyms Meta sends in lower case inside answer codes.
const ANSWER_ACRONYMS = new Set([
  "ceo", "cfo", "cto", "coo", "cio", "cmo", "md", "hr", "it", "ict", "ai",
  "crm", "erp", "sme", "smme", "b2b", "b2c", "vat", "npo", "pty", "ltd",
]);
const TITLE_SMALL_WORDS = new Set(["of", "and", "the", "for", "a", "an", "in", "on", "to"]);

function isCode(value: string) {
  return value.includes("_") || value === value.toLowerCase();
}

function wordCase(word: string, titleCase: boolean, first: boolean) {
  const bare = word.replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (ANSWER_ACRONYMS.has(bare)) return word.toUpperCase();
  // Rand amounts: r5,000 -> R5,000.
  if (/^r\d/i.test(word)) return `R${word.slice(1)}`;
  if (first || (titleCase && !TITLE_SMALL_WORDS.has(bare))) return word.replace(/[a-z]/i, (c) => c.toUpperCase());
  return word;
}

/**
 * A Meta answer code as readable text: "less_than_r5,000" -> "Less than R5,000",
 * "chief_executive_officer_(ceo)" -> "Chief Executive Officer (CEO)" (title case), and lists keep their commas.
 * Text that is already written out is left alone.
 */
export function readableMetaAnswer(value: string, titleCase = false) {
  return value
    .split(",")
    .map((item, index, items) => {
      // Keep "r5,000" together: a comma followed by three digits is a thousands separator.
      return { item, joinNext: /^\d{3}/.test(items[index + 1] ?? "") };
    })
    .reduce<string[]>((parts, { item }, index, all) => {
      if (index > 0 && all[index - 1].joinNext) parts[parts.length - 1] += `,${item}`;
      else parts.push(item);
      return parts;
    }, [])
    .map((item) => {
      const text = clean(item);
      if (!text || !isCode(text)) return text;
      return text
        .replace(/_/g, " ")
        .split(" ")
        .filter(Boolean)
        .map((word, index) => wordCase(word, titleCase, index === 0))
        .join(" ");
    })
    .filter(Boolean)
    .join(", ");
}

export type MetaAnswerTarget = "title" | "company" | "state" | null;

/** Custom form questions that fill Lead fields: the role, the organization's name, the province. */
export function metaAnswerTarget(question: string): MetaAnswerTarget {
  const text = question.toLowerCase().replace(/[^a-z]+/g, " ");
  if (/\b(role|position|job title)\b/.test(text)) return "title";
  if (/\b(name of your (organization|organisation|company|business)|(organization|organisation|company|business) s? ?name)\b/.test(text))
    return "company";
  if (/\b(province|state|region)\b/.test(text)) return "state";
  return null;
}

/**
 * The Lead field value a mapped custom answer stores. The province is written out here ("Free state");
 * lead-form ingest turns it into the province name (province.lib.ts).
 */
export function metaAnswerValue(target: Exclude<MetaAnswerTarget, null>, value: string) {
  if (target === "company") return clean(value);
  return readableMetaAnswer(value, true);
}

export function canReadMetaLeads(scopes: readonly string[] | undefined) {
  return Boolean(scopes?.includes("leads_retrieval"));
}

/** Meta `created_time` ("2026-10-26T08:12:33+0000") → ISO instant, or "" when unreadable. */
export function parseMetaTime(value: string) {
  const normalized = clean(value).replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

/** Unix seconds for the `time_created GREATER_THAN` filter of the next sync. */
export function nextMetaSyncSince(latestSubmittedAt: string | null | undefined, now: Date) {
  const floor = now.getTime() - META_LEAD_LOOKBACK_DAYS * DAY_MS;
  const latest = latestSubmittedAt ? Date.parse(latestSubmittedAt) : NaN;
  const since = Number.isFinite(latest) ? Math.max(floor, latest - META_LEAD_OVERLAP_DAYS * DAY_MS) : floor;
  return Math.floor(since / 1000);
}

export function metaLeadFiltering(sinceUnix: number) {
  return JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: sinceUnix }]);
}

function formatSubmittedAt(iso: string, timeZone: string) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-ZA", { timeZone, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ") + " UTC";
  }
}

/**
 * The ad a Graph lead row came from. The row's own ad_id/ad_name/campaign fields win: a lead read
 * through its form is passed a representative ad that may not be the one it came from.
 */
export function metaSubmissionAd(lead: Json, ad: MetaAdInfo | null): MetaSubmissionAd | null {
  const id = clean(lead.ad_id) || ad?.id || "";
  if (!id) return null;
  const sameAd = ad?.id === id;
  return {
    id,
    name: clean(lead.ad_name) || (sameAd ? ad?.name ?? "" : ""),
    campaignId: clean(lead.campaign_id),
    campaignName: clean(lead.campaign_name) || (sameAd ? ad?.campaignName ?? "" : ""),
  };
}

/** Maps one Graph lead row. Returns null when the row has no lead id. */
export function mapMetaLead(lead: Json, ad: MetaAdInfo | null, timeZone = "Africa/Johannesburg"): LeadFormSubmission | null {
  const submissionId = clean(lead.id);
  if (!submissionId) return null;
  const submittedAt = parseMetaTime(String(lead.created_time ?? ""));
  const result: LeadFormSubmission = {
    submissionId,
    submittedAt,
    submittedLabel: formatSubmittedAt(submittedAt, timeZone),
    campaign: ad?.id ?? clean(lead.ad_id),
    campaignName: ad?.campaignName || ad?.name || "",
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    company: "",
    title: "",
    streetAddress: "",
    state: "",
    answers: [],
  };
  const metaAd = metaSubmissionAd(lead, ad);
  if (metaAd) result.metaAd = metaAd;
  const address: string[] = [];
  let fullName = "";
  for (const field of (Array.isArray(lead.field_data) ? lead.field_data : []) as Json[]) {
    const name = clean(field.name);
    const value = (Array.isArray(field.values) ? field.values : [field.values]).map(clean).filter(Boolean).join(", ");
    if (!name || !value) continue;
    switch (name.toLowerCase()) {
      case "first_name":
        result.firstName = value;
        break;
      case "last_name":
        result.lastName = value;
        break;
      case "full_name":
        fullName = value;
        break;
      case "email":
      case "work_email":
        if (!result.email) result.email = value.toLowerCase();
        break;
      case "phone_number":
      case "work_phone_number":
        if (!result.phone) result.phone = value;
        break;
      case "company_name":
        result.company = value;
        break;
      case "job_title":
        result.title = value;
        break;
      case "street_address":
      case "city":
      case "post_code":
      case "zip_code":
        address.push(value);
        break;
      case "state":
      case "province":
        result.state = readableMetaAnswer(value, true);
        break;
      default: {
        // Custom questions for the role, organization name and province fill those fields (like the
        // exported CSV); the rest stay as readable answers in the lead's source details.
        const target = metaAnswerTarget(name);
        if (target && !result[target]) result[target] = metaAnswerValue(target, value);
        else result.answers.push(`${humanize(name)}: ${readableMetaAnswer(value)}`);
      }
    }
  }
  if (fullName && !result.firstName && !result.lastName) {
    const [first, ...rest] = fullName.split(" ");
    result.firstName = first;
    result.lastName = rest.join(" ");
  }
  result.streetAddress = address.join(", ");
  if (ad?.name && ad.name !== result.campaignName) result.answers.unshift(`Ad: ${ad.name}`);
  return result;
}
