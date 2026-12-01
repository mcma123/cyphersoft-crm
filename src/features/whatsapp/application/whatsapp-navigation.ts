// WhatsApp module URL state: `/whatsapp?section=send|responses|templates|reports|settings`.

export const whatsappSections = ["send", "responses", "templates", "reports", "settings"] as const;
export type WhatsAppSection = (typeof whatsappSections)[number];
export type WhatsAppSearch = { section?: WhatsAppSection };

export function parseWhatsAppSearch(search: Record<string, unknown>): WhatsAppSearch {
  const section = whatsappSections.includes(search.section as WhatsAppSection)
    ? (search.section as WhatsAppSection)
    : undefined;
  return section ? { section } : {};
}

/**
 * Editors get every section; view-only profiles get Responses (chats assigned to them), Reports
 * (their own sends) and Settings.
 */
export function availableWhatsAppSections(canEdit: boolean): WhatsAppSection[] {
  return canEdit ? [...whatsappSections] : ["responses", "reports", "settings"];
}

export function resolveWhatsAppSection(section: WhatsAppSection | undefined, canEdit: boolean): WhatsAppSection {
  const available = availableWhatsAppSections(canEdit);
  if (section && available.includes(section)) return section;
  return canEdit ? "send" : "settings";
}
