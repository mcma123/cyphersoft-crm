// Emails module URL state: `/emails?section=send|templates|reports|settings&templateId=...` plus the
// Reports filter params (see `email-report-filters.ts`).
import { parseEmailReportSearch, type EmailReportSearch } from "./email-report-filters";

export const emailsSections = ["send", "templates", "reports", "settings"] as const;

export type EmailsSection = (typeof emailsSections)[number];

export type EmailsSearch = EmailReportSearch & {
  section?: EmailsSection;
  templateId?: string;
};

export function parseEmailsSearch(search: Record<string, unknown>): EmailsSearch {
  const templateId = typeof search.templateId === "string" ? search.templateId.trim() : "";
  const section = emailsSections.includes(search.section as EmailsSection) ? (search.section as EmailsSection) : undefined;
  return {
    ...(section ? { section } : {}),
    ...(templateId ? { templateId } : {}),
    // Report filters only matter (and only persist) on the Reports section.
    ...(section === "reports" ? parseEmailReportSearch(search) : {}),
  };
}

/** Sections the viewer may open: editors get every section, view-only profiles Reports (own sends) and Settings. */
export function availableEmailsSections(canEdit: boolean): EmailsSection[] {
  return canEdit ? [...emailsSections] : ["reports", "settings"];
}

/** Requested section when allowed; otherwise "send" for editors and "settings" for view-only. */
export function resolveEmailsSection(section: EmailsSection | undefined, canEdit: boolean): EmailsSection {
  const available = availableEmailsSections(canEdit);
  if (section && available.includes(section)) return section;
  return canEdit ? "send" : "settings";
}

/** Search params for opening the Send section with a template preselected. */
export function sendWithTemplateSearch(templateId: string): EmailsSearch {
  return { section: "send", templateId };
}
