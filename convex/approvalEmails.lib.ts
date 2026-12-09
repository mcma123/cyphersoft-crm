import { PRODUCT_NAME } from "./brand.lib.ts";
import { DEFAULT_EMAIL_BRAND, renderNotificationEmail, type EmailBrand } from "./emailLayout.lib.ts";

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
  brand?: EmailBrand;
  settingsUrl?: string | null;
};

const zar = (value: number) =>
  `R ${value.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
  const oneLine = subject.replace(/[\r\n]+/g, " ");
  return renderNotificationEmail(
    {
      subject: oneLine,
      preheader: lead,
      heading: oneLine,
      intro: [lead],
      items: input.quotes.map((quote) => ({ title: `${quote.number} · ${quote.organization} · ${zar(quote.totalZar)}` })),
      sections: note ? [{ paragraphs: [`Note from ${input.actorName}:\n${note}`] }] : [],
      button: link ? { label: action, href: link } : null,
      footerNote: `Sent automatically by ${PRODUCT_NAME} with the Quotes notifications.`,
    },
    input.brand ?? DEFAULT_EMAIL_BRAND,
    { settingsUrl: input.settingsUrl },
  );
}
