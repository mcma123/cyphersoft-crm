// "New leads in the bucket" email to the sales team. Import-free so node tests can load it.

/**
 * One lead as named in the alert (no contact details). `returningOwner` is set for an existing Lead
 * that came back through a new campaign (re-engaged, back to New) and names its current owner.
 */
export type BucketAlertLead = {
  id: string;
  name: string;
  organization: string;
  campaign: string;
  returningOwner?: string;
};

// The email lists at most this many leads; a bigger batch names the rest as a count.
export const BUCKET_ALERT_MAX_LISTED = 100;

export function bucketAlertSourceRef(alertKey: string, recipientUserId: string) {
  return `bucket_alert:${alertKey}:${recipientUserId}`;
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function leadLabel(lead: BucketAlertLead) {
  const name = lead.name.trim();
  const organization = lead.organization.trim();
  return [name, organization].filter(Boolean).join(" · ") || "Unnamed lead";
}

/** `sourceLabel` is the lead form, e.g. "Meta lead form" or "Google Ads lead form". */
export function buildBucketAlertEmail(input: {
  leads: BucketAlertLead[];
  sourceLabel: string;
  bucketTotal: number;
  bucketName: string;
  appUrl: string | null;
}) {
  const origin = input.appUrl ? input.appUrl.replace(/\/+$/, "") : null;
  const leadsUrl = origin ? `${origin}/leads` : null;
  const leadUrl = (lead: BucketAlertLead) => (origin ? `${origin}/leads?lead=${encodeURIComponent(lead.id)}` : null);
  const fresh = input.leads.filter((lead) => lead.returningOwner === undefined);
  const returning = input.leads.filter((lead) => lead.returningOwner !== undefined);
  const count = fresh.length;
  const subject = (() => {
    if (returning.length === 0) {
      return count === 1
        ? `New lead in the bucket: ${leadLabel(fresh[0])} (${input.sourceLabel})`
        : `${plural(count, "new lead")} in the bucket (${input.sourceLabel})`;
    }
    if (count === 0) {
      return returning.length === 1
        ? `Returning lead from a new campaign: ${leadLabel(returning[0])} (${input.sourceLabel})`
        : `${plural(returning.length, "returning lead")} from a new campaign (${input.sourceLabel})`;
    }
    return `${plural(count, "new lead")} and ${plural(returning.length, "returning lead")} (${input.sourceLabel})`;
  })().replace(/[\r\n]+/g, " ");

  // Every lead counts towards the listing cap; new bucket leads are listed first.
  const listedFresh = fresh.slice(0, BUCKET_ALERT_MAX_LISTED);
  const listedReturning = returning.slice(0, Math.max(0, BUCKET_ALERT_MAX_LISTED - listedFresh.length));
  const moreFresh = count - listedFresh.length;
  const moreReturning = returning.length - listedReturning.length;
  const intro = `${count === 1 ? "A new lead has" : `${plural(count, "new lead")} have`} come in from a ${input.sourceLabel} and ${count === 1 ? "is" : "are"} waiting in the bucket.`;
  const returningIntro = `${returning.length === 1 ? "A lead we already had has" : `${plural(returning.length, "lead")} we already had have`} come back through a new campaign on a ${input.sourceLabel}. ${returning.length === 1 ? "It is" : "They are"} marked New again: they are interested, please call ${returning.length === 1 ? "them" : "each of them"}.`;
  const outro = [
    `There ${input.bucketTotal === 1 ? "is" : "are"} now ${plural(input.bucketTotal, "lead")} in the bucket.`,
    `To claim a lead, open it and reassign it to yourself (Leads, filter Lead Owner = ${input.bucketName}).`,
  ];
  const suffix = (lead: BucketAlertLead) =>
    [lead.campaign, lead.returningOwner !== undefined ? `owner: ${lead.returningOwner}` : ""].filter(Boolean).join(", ");

  const textLines = (leads: BucketAlertLead[], more: number, word: string) => [
    ...leads.map((lead) => {
      const url = leadUrl(lead);
      const extra = suffix(lead);
      return `- ${leadLabel(lead)}${extra ? ` (${extra})` : ""}${url ? `\n  ${url}` : ""}`;
    }),
    ...(more > 0 ? [`- and ${plural(more, word)}`] : []),
  ];
  const text = [
    ...(count > 0 ? [intro, "", ...textLines(listedFresh, moreFresh, "more lead"), ""] : []),
    ...(returning.length > 0 ? [returningIntro, "", ...textLines(listedReturning, moreReturning, "more returning lead"), ""] : []),
    ...outro,
    ...(leadsUrl ? ["", `Open Leads: ${leadsUrl}`] : []),
  ].join("\n");

  const htmlList = (leads: BucketAlertLead[], more: number, word: string) => {
    const rows = leads
      .map((lead) => {
        const url = leadUrl(lead);
        const label = escapeHtml(leadLabel(lead));
        const extra = suffix(lead);
        return (
          `<li style="margin:0 0 6px">${url ? `<a href="${escapeHtml(url)}" style="color:#2563eb">${label}</a>` : label}` +
          (extra ? ` <span style="color:#64748b">(${escapeHtml(extra)})</span>` : "") +
          `</li>`
        );
      })
      .join("");
    return `<ul style="margin:0 0 12px;padding-left:20px">${rows}${more > 0 ? `<li>and ${escapeHtml(plural(more, word))}</li>` : ""}</ul>`;
  };
  const html = [
    ...(count > 0 ? [`<p style="margin:0 0 12px">${escapeHtml(intro)}</p>`, htmlList(listedFresh, moreFresh, "more lead")] : []),
    ...(returning.length > 0
      ? [`<p style="margin:0 0 12px">${escapeHtml(returningIntro)}</p>`, htmlList(listedReturning, moreReturning, "more returning lead")]
      : []),
    ...outro.map((line) => `<p style="margin:0 0 12px">${escapeHtml(line)}</p>`),
    ...(leadsUrl
      ? [`<p style="margin:16px 0 0"><a href="${escapeHtml(leadsUrl)}" style="background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">Open Leads</a></p>`]
      : []),
  ].join("\n");
  return { subject, text, html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">${html}</div>` };
}

/** A queued lead in the daily summary, with the lead form it came from. */
export type DigestLead = BucketAlertLead & { sourceLabel: string };

/**
 * The 08:00 daily summary: one section per lead form in the usual wording ("N new leads have come in
 * from a Meta lead form and are waiting in the bucket.") with linked "Name · Organization (Campaign)"
 * lines, then returning leads with their owner, the bucket total, and how to claim. Null when nothing
 * is queued, so no email goes out.
 */
export function buildDailyDigestEmail(input: {
  leads: DigestLead[];
  bucketTotal: number;
  bucketName: string;
  appUrl: string | null;
}) {
  if (!input.leads.length) return null;
  const origin = input.appUrl ? input.appUrl.replace(/\/+$/, "") : null;
  const leadsUrl = origin ? `${origin}/leads` : null;
  const leadUrl = (lead: BucketAlertLead) => (origin ? `${origin}/leads?lead=${encodeURIComponent(lead.id)}` : null);
  const suffix = (lead: BucketAlertLead) =>
    [lead.campaign, lead.returningOwner !== undefined ? `owner: ${lead.returningOwner}` : ""].filter(Boolean).join(", ");

  const fresh = input.leads.filter((lead) => lead.returningOwner === undefined);
  const returning = input.leads.filter((lead) => lead.returningOwner !== undefined);
  const sources = [...new Set(input.leads.map((lead) => lead.sourceLabel))];
  const sections: { intro: string; leads: DigestLead[] }[] = [];
  for (const source of sources) {
    const group = fresh.filter((lead) => lead.sourceLabel === source);
    if (!group.length) continue;
    sections.push({
      intro: `${group.length === 1 ? "A new lead has" : `${plural(group.length, "new lead")} have`} come in from a ${source} and ${group.length === 1 ? "is" : "are"} waiting in the bucket.`,
      leads: group,
    });
  }
  if (returning.length) {
    sections.push({
      intro: `${returning.length === 1 ? "A lead we already had has" : `${plural(returning.length, "lead")} we already had have`} come back through a new campaign. ${returning.length === 1 ? "It is" : "They are"} marked New again: they are interested, please call ${returning.length === 1 ? "them" : "each of them"}.`,
      leads: returning,
    });
  }

  const subject = `Daily new leads: ${plural(fresh.length, "new lead")}${returning.length ? ` and ${plural(returning.length, "returning lead")}` : ""} (${sources.join(", ")})`;
  const outro = [
    `There ${input.bucketTotal === 1 ? "is" : "are"} now ${plural(input.bucketTotal, "lead")} in the bucket.`,
    `To claim a lead, open it and reassign it to yourself (Leads, filter Lead Owner = ${input.bucketName}).`,
  ];

  const text = [
    ...sections.flatMap((section) => [
      section.intro,
      "",
      ...section.leads.map((lead) => {
        const url = leadUrl(lead);
        const extra = suffix(lead);
        return `- ${leadLabel(lead)}${extra ? ` (${extra})` : ""}${url ? `\n  ${url}` : ""}`;
      }),
      "",
    ]),
    ...outro,
    ...(leadsUrl ? ["", `Open Leads: ${leadsUrl}`] : []),
  ].join("\n");

  const html = [
    ...sections.flatMap((section) => [
      `<p style="margin:0 0 12px">${escapeHtml(section.intro)}</p>`,
      `<ul style="margin:0 0 16px;padding-left:20px">${section.leads
        .map((lead) => {
          const url = leadUrl(lead);
          const label = escapeHtml(leadLabel(lead));
          const extra = suffix(lead);
          return (
            `<li style="margin:0 0 6px">${url ? `<a href="${escapeHtml(url)}" style="color:#2563eb">${label}</a>` : label}` +
            (extra ? ` <span style="color:#64748b">(${escapeHtml(extra)})</span>` : "") +
            `</li>`
          );
        })
        .join("")}</ul>`,
    ]),
    ...outro.map((line) => `<p style="margin:0 0 12px">${escapeHtml(line)}</p>`),
    ...(leadsUrl
      ? [`<p style="margin:16px 0 0"><a href="${escapeHtml(leadsUrl)}" style="background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">Open Leads</a></p>`]
      : []),
  ].join("\n");
  return { subject, text, html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">${html}</div>` };
}
