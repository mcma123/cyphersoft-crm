import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { BulkEmailTemplateOption } from "@/components/bulk-email-composer";

/**
 * Template options for every email composer (Emails > Send, module bulk dialogs, record drawers,
 * quote sends). Loads only while `enabled`; returns `undefined` while loading or when the viewer
 * can't use templates (the server decides), so the composer hides the picker.
 */
export function useBulkEmailTemplates(enabled: boolean): BulkEmailTemplateOption[] | undefined {
  const list = useQuery(api.emailTemplates.listTemplateOptions, enabled ? {} : "skip");
  if (!list) return undefined;
  return list.map((template) => ({
    id: template.id,
    name: template.name,
    subject: template.subject,
    body: template.body,
    bodyDocument: template.bodyDocument,
    shared: template.shared,
  }));
}
