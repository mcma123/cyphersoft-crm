// One branded layout for every automated CRM email (reminders, notifications, digests, approvals).
// Pure and dependency-free: imported by "use node" actions, Convex functions and tests.
// Table-based with inline CSS so it renders in Outlook, Gmail and Apple Mail; always paired with a
// plain-text version.

export type EmailBrand = {
  /** Shown in the header and footer, e.g. "Cyphersoft". */
  companyName: string;
  /** Header colour (hex). */
  accentColor?: string;
  /** Footer sign-off line, e.g. "Cyphersoft". */
  signOff?: string;
  /** Optional website shown in the footer. */
  website?: string;
};

export type EmailRow = { label: string; value: string; href?: string | null };
export type EmailItem = {
  title: string;
  detail?: string | null;
  href?: string | null;
  tone?: "normal" | "warning" | "danger";
};
export type EmailSection = {
  heading?: string;
  rows?: EmailRow[];
  items?: EmailItem[];
  paragraphs?: string[];
  emptyText?: string;
};

export type NotificationEmailContent = {
  subject: string;
  /** Hidden preview text shown by inbox lists. */
  preheader?: string;
  heading: string;
  /** Opening paragraphs (plain text; newlines kept). */
  intro?: string[];
  rows?: EmailRow[];
  items?: EmailItem[];
  sections?: EmailSection[];
  button?: { label: string; href: string } | null;
  /** Small print above the footer, e.g. why the email was sent. */
  footerNote?: string;
};

export const DEFAULT_ACCENT = "#1d4ed8";

/** Marker inside the card where other helpers (e.g. add-to-calendar links) insert extra HTML. */
export const EXTRA_CONTENT_SLOT = "<!--crm-extra-->";

export const DEFAULT_EMAIL_BRAND: EmailBrand = {
  companyName: "Cyphersoft",
  accentColor: DEFAULT_ACCENT,
  signOff: "Cyphersoft",
};

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only http(s) and mailto links are rendered; anything else is dropped. */
export function safeHref(href: string | null | undefined) {
  if (!href) return null;
  const trimmed = href.trim();
  return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : null;
}

function safeColor(color: string | undefined) {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_ACCENT;
}

const TONE_COLORS: Record<NonNullable<EmailItem["tone"]>, string> = {
  normal: "#111827",
  warning: "#b45309",
  danger: "#b91c1c",
};

function paragraphHtml(text: string) {
  return `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#374151;">${escapeHtml(text).replace(/\n/g, "<br>")}</p>`;
}

function rowsHtml(rows: EmailRow[]) {
  if (!rows.length) return "";
  const body = rows
    .map((row) => {
      const href = safeHref(row.href);
      const value = href
        ? `<a href="${escapeHtml(href)}" style="color:#1d4ed8;text-decoration:underline;">${escapeHtml(row.value)}</a>`
        : escapeHtml(row.value).replace(/\n/g, "<br>");
      return `<tr><td style="padding:8px 12px 8px 0;font-size:13px;color:#6b7280;vertical-align:top;white-space:nowrap;">${escapeHtml(row.label)}</td><td style="padding:8px 0;font-size:14px;color:#111827;vertical-align:top;">${value}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:4px 0 18px;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;">${body}</table>`;
}

function itemsHtml(items: EmailItem[]) {
  if (!items.length) return "";
  const body = items
    .map((item) => {
      const href = safeHref(item.href);
      const color = TONE_COLORS[item.tone ?? "normal"];
      const title = href
        ? `<a href="${escapeHtml(href)}" style="color:${color};text-decoration:none;font-weight:600;">${escapeHtml(item.title)}</a>`
        : `<span style="color:${color};font-weight:600;">${escapeHtml(item.title)}</span>`;
      const detail = item.detail
        ? `<div style="font-size:13px;color:#6b7280;margin-top:2px;">${escapeHtml(item.detail)}</div>`
        : "";
      return `<tr><td style="padding:10px 0;border-bottom:1px solid #f3f4f6;font-size:14px;">${title}${detail}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 18px;">${body}</table>`;
}

function sectionHtml(section: EmailSection) {
  const heading = section.heading
    ? `<h2 style="margin:22px 0 8px;font-size:15px;font-weight:700;color:#111827;">${escapeHtml(section.heading)}</h2>`
    : "";
  const empty =
    !section.rows?.length &&
    !section.items?.length &&
    !section.paragraphs?.length &&
    section.emptyText
      ? `<p style="margin:0 0 14px;font-size:14px;color:#6b7280;">${escapeHtml(section.emptyText)}</p>`
      : "";
  return `${heading}${(section.paragraphs ?? []).map(paragraphHtml).join("")}${rowsHtml(section.rows ?? [])}${itemsHtml(section.items ?? [])}${empty}`;
}

function rowsText(rows: EmailRow[]) {
  return rows.map(
    (row) =>
      `${row.label}: ${row.value}${row.href && safeHref(row.href) && row.href !== row.value ? ` (${row.href})` : ""}`,
  );
}

function itemsText(items: EmailItem[]) {
  return items.map(
    (item) =>
      `- ${item.title}${item.detail ? ` (${item.detail})` : ""}${item.href && safeHref(item.href) ? `\n  ${item.href}` : ""}`,
  );
}

/** Renders the content into the branded HTML email plus a plain-text version. */
export function renderNotificationEmail(
  content: NotificationEmailContent,
  brand: EmailBrand,
  options: { settingsUrl?: string | null } = {},
): { subject: string; html: string; text: string } {
  const accent = safeColor(brand.accentColor);
  const company = brand.companyName.trim() || "Cyphersoft";
  const button = content.button && safeHref(content.button.href) ? content.button : null;
  const settingsUrl = safeHref(options.settingsUrl);
  const website = safeHref(brand.website);
  const sections: EmailSection[] = [
    { paragraphs: content.intro ?? [], rows: content.rows ?? [], items: content.items ?? [] },
    ...(content.sections ?? []),
  ];

  const buttonHtml = button
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 22px;"><tr><td style="border-radius:8px;background:${accent};"><a href="${escapeHtml(button.href)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(button.label)}</a></td></tr></table>`
    : "";
  const footerLines = [
    content.footerNote ? escapeHtml(content.footerNote) : "",
    settingsUrl
      ? `<a href="${escapeHtml(settingsUrl)}" style="color:#6b7280;text-decoration:underline;">Manage your notification emails</a>`
      : "",
    `${escapeHtml(brand.signOff?.trim() || company)}${website ? ` · <a href="${escapeHtml(website)}" style="color:#6b7280;text-decoration:none;">${escapeHtml(website.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>` : ""}`,
  ].filter(Boolean);

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.preheader ?? content.heading)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
<tr><td style="background:${accent};padding:18px 28px;font-size:17px;font-weight:700;color:#ffffff;letter-spacing:0.2px;">${escapeHtml(company)}</td></tr>
<tr><td style="padding:28px 28px 12px;">
<h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:#111827;">${escapeHtml(content.heading)}</h1>
${sections.map(sectionHtml).join("")}
${buttonHtml}
${EXTRA_CONTENT_SLOT}
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #f3f4f6;font-size:12px;line-height:1.6;color:#6b7280;">${footerLines.join("<br>")}</td></tr>
</table></td></tr></table></body></html>`;

  // The plain text opens with the greeting when there is one (the subject already says what it's about).
  const textParts: string[] = content.intro?.length ? [] : [content.heading, ""];
  for (const section of sections) {
    if (section.heading) textParts.push(section.heading.toUpperCase());
    for (const paragraph of section.paragraphs ?? []) textParts.push(paragraph, "");
    textParts.push(...rowsText(section.rows ?? []), ...itemsText(section.items ?? []));
    if (
      !section.rows?.length &&
      !section.items?.length &&
      !section.paragraphs?.length &&
      section.emptyText
    )
      textParts.push(section.emptyText);
    textParts.push("");
  }
  if (button) textParts.push(`${button.label}: ${button.href}`, "");
  if (content.footerNote) textParts.push(content.footerNote);
  if (settingsUrl) textParts.push(`Manage your notification emails: ${settingsUrl}`);
  textParts.push(brand.signOff?.trim() || company);
  const text = textParts
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { subject: content.subject, html, text };
}

/** Where users switch notification emails on and off. */
export function notificationSettingsUrl(origin: string | null) {
  return origin ? `${origin}/settings?section=notifications` : null;
}
