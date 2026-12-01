import { PRODUCT_NAME } from "./brand.lib.ts";

// Internal approval emails that go out with the Quotes bell notifications (quote review and
// invoice-conversion requests/outcomes). Import-free so the browser and Node tests can load it.

export const APPROVAL_EVENTS = [
  "review_requested",
  "review_approved",
  "changes_requested",
  "conversion_requested",
  "conversion_approved",
  "conversion_returned",
] as const;
export type ApprovalEvent = (typeof APPROVAL_EVENTS)[number];

/** Requests go to every Sales Manager (not Admins); outcomes go back to the salesperson. */
export function approvalEventGoesToManagers(event: ApprovalEvent) {
  return event === "review_requested" || event === "conversion_requested";
}

export type ApprovalEmailQuote = {
  id: string;
  number: string;
  organization: string;
  totalZar: number;
};

export type ApprovalEmailInput = {
  actorName: string;
  quotes: ApprovalEmailQuote[];
  note?: string | null;
  /** Absolute CRM origin (e.g. https://crm.example.com) or null when not configured. */
  appUrl: string | null;
};

const zar = (value: number) =>
  `R ${value.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The CRM page each email opens; matches quoteNotificationSearch (Quotes bell navigation). */
export function approvalPath(event: ApprovalEvent, quoteIds: readonly string[]) {
  const single = quoteIds.length === 1 ? quoteIds[0] : null;
  switch (event) {
    case "review_requested":
      return single ? `/quotes?section=items&quote=${encodeURIComponent(single)}` : "/quotes?section=items";
    case "conversion_requested":
      return "/quotes?section=conversions";
    case "review_approved":
      return "/quotes?section=quotes";
    case "conversion_approved":
      return "/quotes?section=invoices";
    case "changes_requested":
    case "conversion_returned":
      return single ? `/quotes?quote=${encodeURIComponent(single)}` : "/quotes?section=quotes";
  }
}

/** Stable per recipient and event, so a retried send is logged and delivered once. */
export function approvalSourceRef(event: ApprovalEvent, eventKey: string, recipientUserId: string) {
  return `approval:${event}:${eventKey}:${recipientUserId}`;
}

function headline(event: ApprovalEvent, input: ApprovalEmailInput) {
  const count = input.quotes.length;
  const first = input.quotes[0];
  const one = count === 1 && first;
  const subjectQuote = one ? `${first.number} · ${first.organization} · ${zar(first.totalZar)}` : `${count} quotes`;
  switch (event) {
    case "review_requested":
      return {
        subject: `Approval needed: ${subjectQuote}`,
        lead: `${input.actorName} sent ${one ? "a quote" : `${count} quotes`} for your approval.`,
        action: "Review in the CRM",
      };
    case "review_approved":
      return {
        subject: `Quote approved: ${subjectQuote}`,
        lead: `${input.actorName} approved your quote. You can now email it to the customer.`,
        action: "Open the quote",
      };
    case "changes_requested":
      return {
        subject: `Changes requested: ${subjectQuote}`,
        lead: `${input.actorName} returned your quote with changes to make.`,
        action: "Open the quote",
      };
    case "conversion_requested":
      return {
        subject: `Invoice approval needed: ${subjectQuote}`,
        lead: `${input.actorName} asked to convert ${one ? "a quote" : `${count} quotes`} to an invoice.`,
        action: "Review invoice requests",
      };
    case "conversion_approved":
      return {
        subject: `Invoice approved: ${subjectQuote}`,
        lead: `${input.actorName} approved your invoice request. The invoice has been created.`,
        action: "Open invoices",
      };
    case "conversion_returned":
      return {
        subject: `Invoice request returned: ${subjectQuote}`,
        lead: `${input.actorName} returned your invoice request.`,
        action: "Open the quote",
      };
  }
}

/** Subject, plain text, and HTML for one approval email. */
export function buildApprovalEmail(event: ApprovalEvent, input: ApprovalEmailInput) {
  const { subject, lead, action } = headline(event, input);
  const note = input.note?.trim() || "";
  const link = input.appUrl
    ? `${input.appUrl.replace(/\/+$/, "")}${approvalPath(event, input.quotes.map((quote) => quote.id))}`
    : null;
  const lines = input.quotes.map((quote) => `${quote.number} · ${quote.organization} · ${zar(quote.totalZar)}`);

  const text = [
    lead,
    "",
    ...lines,
    ...(note ? ["", `Note from ${input.actorName}:`, note] : []),
    ...(link ? ["", `${action}: ${link}`] : []),
  ].join("\n");

  const rows = input.quotes
    .map(
      (quote) =>
        `<tr><td style="padding:6px 12px 6px 0;font-weight:600">${escapeHtml(quote.number)}</td>` +
        `<td style="padding:6px 12px 6px 0">${escapeHtml(quote.organization)}</td>` +
        `<td style="padding:6px 0;text-align:right;white-space:nowrap">${escapeHtml(zar(quote.totalZar))}</td></tr>`,
    )
    .join("");
  const html =
    `<!doctype html><html lang="en"><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.6">` +
    `<div style="max-width:600px;margin:0 auto;padding:24px"><div style="background:#ffffff;padding:24px;border-radius:12px">` +
    `<p style="margin:0 0 16px">${escapeHtml(lead)}</p>` +
    `<table style="border-collapse:collapse;font-size:14px;margin:0 0 16px">${rows}</table>` +
    (note
      ? `<p style="margin:0 0 4px;font-size:13px;color:#64748b">Note from ${escapeHtml(input.actorName)}:</p>` +
        `<blockquote style="margin:0 0 16px;padding:8px 12px;border-left:3px solid #cbd5e1;background:#f1f5f9;white-space:pre-wrap">${escapeHtml(note)}</blockquote>`
      : "") +
    (link
      ? `<p style="margin:0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0f6b57;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">${escapeHtml(action)}</a></p>`
      : "") +
    `</div><p style="margin:16px 0 0;text-align:center;color:#94a3b8;font-size:12px">Sent automatically by ${PRODUCT_NAME}</p></div></body></html>`;

  return { subject: subject.replace(/[\r\n]+/g, " "), text, html };
}
