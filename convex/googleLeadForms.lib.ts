// Pure rules for turning Google Ads lead-form submissions (GAQL `lead_form_submission_data`) into
// CRM Leads. Import-free so node tests can load it directly.

export const GOOGLE_LEAD_FORM_SOURCE = "Google ads";
export const GOOGLE_LEAD_FORM_DATA_SOURCE = "Google Ads lead form";
// Google keeps lead-form submissions for 30 days; overlap re-reads recent ones (deduped by id).
export const LEAD_FORM_RETENTION_DAYS = 30;
export const LEAD_FORM_OVERLAP_DAYS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

type Json = Record<string, any>;

export type LeadFormSubmission = {
  submissionId: string;
  // ISO instant, and the same time for people in the Ads account time zone.
  submittedAt: string;
  submittedLabel: string;
  campaign: string;
  campaignName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  title: string;
  streetAddress: string;
  state: string;
  // "Question: answer" lines for everything without a CRM field.
  answers: string[];
  // Meta only: the ad the lead came from (Reports > Meta ads ROI).
  metaAd?: MetaSubmissionAd;
};

export type MetaSubmissionAd = { id: string; name: string; campaignId: string; campaignName: string };

const FIELD_LABELS: Record<string, string> = {
  FULL_NAME: "Full name",
  FIRST_NAME: "First name",
  LAST_NAME: "Last name",
  EMAIL: "Email",
  WORK_EMAIL: "Work email",
  PHONE_NUMBER: "Phone",
  WORK_PHONE: "Work phone",
  COMPANY_NAME: "Company",
  JOB_TITLE: "Job title",
  CITY: "City",
  REGION: "Region",
  COUNTRY: "Country",
  POSTAL_CODE: "Postal code",
  STREET_ADDRESS: "Street address",
};

function clean(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function humanize(fieldType: string) {
  return FIELD_LABELS[fieldType] ?? fieldType.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function zoneOffsetMs(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Google Ads reports `submission_date_time` as "yyyy-MM-dd HH:mm:ss[.SSS]" in the Ads account time
 * zone (an explicit offset is honoured if present). Returns an ISO instant, or "" when unreadable.
 */
export function parseSubmissionDateTime(value: string, timeZone = "UTC") {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(value.trim());
  if (!match) return "";
  const [, y, mo, d, h, mi, sec, fraction = "", zone] = match;
  const millis = Math.round(Number(`0${fraction || ".0"}`) * 1000);
  const wall = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec), millis);
  if (!Number.isFinite(wall)) return "";
  if (zone) {
    const offset = zone === "Z" ? 0 : (() => {
      const [, sign, hh, mm] = /^([+-])(\d{2}):?(\d{2})$/.exec(zone)!;
      return (sign === "-" ? -1 : 1) * (Number(hh) * 60 + Number(mm)) * 60_000;
    })();
    return new Date(wall - offset).toISOString();
  }
  try {
    const first = wall - zoneOffsetMs(wall, timeZone);
    return new Date(wall - zoneOffsetMs(first, timeZone)).toISOString();
  } catch {
    return new Date(wall).toISOString();
  }
}

/** GAQL datetime literal for the lower bound of the next sync. */
export function nextSyncSince(latestSubmittedAt: string | null | undefined, now: Date) {
  const floor = now.getTime() - LEAD_FORM_RETENTION_DAYS * DAY_MS;
  const latest = latestSubmittedAt ? Date.parse(latestSubmittedAt) : NaN;
  const since = Number.isFinite(latest) ? Math.max(floor, latest - LEAD_FORM_OVERLAP_DAYS * DAY_MS) : floor;
  return new Date(since).toISOString().replace("T", " ").slice(0, 19);
}

export function leadFormSubmissionQuery(since: string) {
  return [
    "SELECT lead_form_submission_data.id, lead_form_submission_data.submission_date_time,",
    "lead_form_submission_data.lead_form_submission_fields,",
    "lead_form_submission_data.custom_lead_form_submission_fields,",
    "lead_form_submission_data.campaign",
    "FROM lead_form_submission_data",
    `WHERE lead_form_submission_data.submission_date_time >= '${since}'`,
    "ORDER BY lead_form_submission_data.submission_date_time",
    "LIMIT 1000",
  ].join(" ");
}

export function campaignNameQuery(resourceNames: readonly string[]) {
  const list = resourceNames.map((name) => `'${name.replace(/'/g, "")}'`).join(", ");
  return `SELECT campaign.resource_name, campaign.name FROM campaign WHERE campaign.resource_name IN (${list})`;
}

/** Maps one `googleAds:search` row. Returns null when the row has no submission id. */
export function mapLeadFormSubmission(
  row: Json,
  campaignNames: ReadonlyMap<string, string> = new Map(),
  timeZone = "UTC",
): LeadFormSubmission | null {
  const data = row.leadFormSubmissionData ?? {};
  const submissionId = clean(data.id);
  if (!submissionId) return null;
  const campaign = clean(data.campaign);
  const result: LeadFormSubmission = {
    submissionId,
    submittedAt: parseSubmissionDateTime(clean(data.submissionDateTime), timeZone),
    submittedLabel: "",
    campaign,
    campaignName: campaignNames.get(campaign) ?? "",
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
  const address: string[] = [];
  for (const field of (data.leadFormSubmissionFields ?? []) as Json[]) {
    const type = clean(field.fieldType);
    const value = clean(field.fieldValue);
    if (!value) continue;
    switch (type) {
      case "FIRST_NAME":
        result.firstName = value;
        break;
      case "LAST_NAME":
        result.lastName = value;
        break;
      case "FULL_NAME": {
        if (result.firstName || result.lastName) break;
        const [first, ...rest] = value.split(" ");
        result.firstName = first;
        result.lastName = rest.join(" ");
        break;
      }
      case "EMAIL":
      case "WORK_EMAIL":
        if (!result.email) result.email = value.toLowerCase();
        break;
      case "PHONE_NUMBER":
      case "WORK_PHONE":
        if (!result.phone) result.phone = value;
        break;
      case "COMPANY_NAME":
        result.company = value;
        break;
      case "JOB_TITLE":
        result.title = value;
        break;
      case "STREET_ADDRESS":
      case "CITY":
      case "POSTAL_CODE":
        address.push(value);
        break;
      case "REGION":
        result.state = value;
        break;
      default:
        result.answers.push(`${humanize(type)}: ${value}`);
    }
  }
  result.streetAddress = address.join(", ");
  result.submittedLabel = formatSubmittedAt(result.submittedAt, timeZone);
  for (const field of (data.customLeadFormSubmissionFields ?? []) as Json[]) {
    const question = clean(field.questionText);
    const value = clean(field.fieldValue);
    if (question && value) result.answers.push(`${question}: ${value}`);
  }
  return result;
}

export function hasLeadFormIdentity(submission: LeadFormSubmission) {
  return Boolean(
    submission.firstName || submission.lastName || submission.email || submission.phone || submission.company,
  );
}

export function formatSubmittedAt(iso: string, timeZone = "UTC") {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-ZA", { timeZone, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ") + " UTC";
  }
}

function submittedLabel(submission: LeadFormSubmission) {
  return submission.submittedLabel || "an unknown time";
}

/** Lead description for a new lead created from a submission. `label` names the form source (Meta reuses this). */
export function leadFormDescription(submission: LeadFormSubmission, label = GOOGLE_LEAD_FORM_DATA_SOURCE) {
  const header = [label, submission.campaignName, `submitted ${submittedLabel(submission)}`]
    .filter(Boolean)
    .join(" · ");
  return [header, ...submission.answers].join("\n");
}

/** Note added to an existing lead when the same person submits the form again. */
export function leadFormNoteText(submission: LeadFormSubmission, label = GOOGLE_LEAD_FORM_DATA_SOURCE) {
  const who = [
    [submission.firstName, submission.lastName].filter(Boolean).join(" "),
    submission.email,
    submission.phone,
    submission.company,
  ].filter(Boolean);
  return [
    `${label} submission${submission.campaignName ? ` (${submission.campaignName})` : ""} on ${submittedLabel(submission)} matched this lead by email or phone.`,
    ...(who.length ? [`Details: ${who.join(" · ")}`] : []),
    ...submission.answers,
  ].join("\n");
}
