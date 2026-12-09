// "Demo rescheduled" notices (demoRescheduleEmails.sendRescheduled): who gets one and what it says.
// Imports only the pure email layout, so Convex functions, the node action and tests share it.
import { DEFAULT_EMAIL_BRAND, renderNotificationEmail, type EmailBrand } from "./emailLayout.lib.ts";

export type RescheduleRecipient = {
  role: "customer" | "team" | "guest";
  userId: string | null;
  name: string;
  email: string | null;
};

function normalize(email: string | null | undefined) {
  const value = email?.trim().toLowerCase() ?? "";
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

/**
 * The lead/customer, the team members on the demo (salesperson and people added), and outside
 * guests, each address once. The person who made the change is left out; team members without an
 * email are kept (logged as not notified).
 */
export function rescheduleRecipients(input: {
  customer: { name: string; email: string | null } | null;
  team: Array<{ userId: string; name: string; email: string | null }>;
  guests: readonly string[];
  changedByUserId: string;
}): RescheduleRecipient[] {
  const recipients: RescheduleRecipient[] = [];
  const seenEmails = new Set<string>();
  const seenUsers = new Set<string>();
  const customerEmail = normalize(input.customer?.email);
  if (input.customer && customerEmail) {
    seenEmails.add(customerEmail);
    recipients.push({ role: "customer", userId: null, name: input.customer.name, email: customerEmail });
  }
  for (const member of input.team) {
    if (member.userId === input.changedByUserId || seenUsers.has(member.userId)) continue;
    seenUsers.add(member.userId);
    const email = normalize(member.email);
    if (email && seenEmails.has(email)) continue;
    if (email) seenEmails.add(email);
    recipients.push({ role: "team", userId: member.userId, name: member.name, email });
  }
  for (const raw of input.guests) {
    const email = normalize(raw);
    if (!email || seenEmails.has(email)) continue;
    seenEmails.add(email);
    recipients.push({ role: "guest", userId: null, name: "", email });
  }
  return recipients;
}

export function demoRescheduledEmail(input: {
  /** "meeting_link": the demo didn't move; this sends its (new) online meeting link. */
  purpose?: "rescheduled" | "meeting_link";
  recipientName: string;
  organization: string;
  productLabel: string;
  demoType: string;
  previousWhen: string | null;
  when: string;
  zone: string;
  changedByName: string;
  /** Online demo. */
  online: boolean;
  /** The demo's meeting link, when it has one. */
  joinUrl?: string | null;
  calendarAttached: boolean;
  crmUrl?: string | null;
  /** Live Company Profile sign-off. */
  emailSignOff: string;
  brand?: EmailBrand;
}) {
  const firstName = input.recipientName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hi ${firstName},` : "Hello,";
  const organization = input.organization.trim() || "your organization";
  const linkOnly = input.purpose === "meeting_link";
  const subject = `${linkOnly ? "Online meeting link" : "Demo rescheduled"} - ${organization}, ${input.when}`
    .replace(/[\r\n]+/g, " ")
    .slice(0, 200);
  const moved = linkOnly
    ? `Here is the online meeting link for the ${organization} demo on ${input.when} (${input.zone} time).`
    : input.previousWhen
    ? `The ${organization} demo has been moved from ${input.previousWhen} to ${input.when} (${input.zone} time).`
    : `The ${organization} demo has been moved to ${input.when} (${input.zone} time).`;
  const details = [
    input.productLabel.trim() ? `Product: ${input.productLabel.trim()}` : "",
    input.demoType.trim() ? `Demo type: ${input.demoType.trim()}` : "",
    input.changedByName.trim() ? `Changed by: ${input.changedByName.trim()}` : "",
  ].filter(Boolean);
  const notes = [
    input.joinUrl
      ? `Join the meeting: ${input.joinUrl}`
      : input.online
        ? "The online meeting link will be sent to you separately."
        : "",
    input.calendarAttached ? "An updated calendar invitation is attached." : "",
  ].filter(Boolean);
  const text = [
    greeting,
    moved,
    details.join("\n"),
    ...notes,
    input.crmUrl ? `View it in the CRM: ${input.crmUrl}` : "",
    `Kind regards\n${input.emailSignOff}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const { html } = renderNotificationEmail(
    {
      subject,
      preheader: moved,
      heading: linkOnly ? `Online meeting link: ${organization}` : `Demo rescheduled: ${organization}`,
      intro: [greeting, moved],
      rows: [
        { label: "When", value: `${input.when} (${input.zone})` },
        ...(input.previousWhen && !linkOnly ? [{ label: "Was", value: input.previousWhen }] : []),
        ...(input.productLabel.trim() ? [{ label: "Product", value: input.productLabel.trim() }] : []),
        ...(input.demoType.trim() ? [{ label: "Demo type", value: input.demoType.trim() }] : []),
        ...(input.changedByName.trim() ? [{ label: "Changed by", value: input.changedByName.trim() }] : []),
        ...(input.joinUrl ? [{ label: "Join the meeting", value: input.joinUrl, href: input.joinUrl }] : []),
      ],
      sections: [
        {
          paragraphs: [
            ...notes.filter((note) => !(input.joinUrl && note.endsWith(input.joinUrl))),
            `Kind regards\n${input.emailSignOff}`,
          ],
        },
      ],
      button: input.joinUrl
        ? { label: "Join the meeting", href: input.joinUrl }
        : input.crmUrl
          ? { label: "View it in the CRM", href: input.crmUrl }
          : null,
    },
    input.brand ?? DEFAULT_EMAIL_BRAND,
  );
  return { subject, text, html };
}

/** Log sourceRef and Resend idempotency key: one notice per person per reschedule. */
export function demoRescheduledSourceRef(demoId: string, recipientKey: string, changeKey: string) {
  return `demo_rescheduled:${demoId}:${recipientKey}:${changeKey}`;
}
