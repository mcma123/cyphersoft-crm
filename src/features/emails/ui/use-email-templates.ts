import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { EmailTemplateSummary } from "../../../../convex/emailTemplates.lib";

export type EmailTemplateList = {
  templates: EmailTemplateSummary[];
  canManageShared: boolean;
  maxTemplates: number;
};

type TemplateContent = { name: string; subject: string; body: string; bodyDocument?: string };
type TemplateIdArgs = { templateId: string };

const asTemplateId = (templateId: string) => templateId as Id<"crm_email_templates">;

/** Convex function references for `convex/emailTemplates.ts`. */
export const emailTemplateRefs = api.emailTemplates;

/** Reactive template list plus the template mutations. Pass `enabled: false` to skip the query. */
export function useEmailTemplates(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled ?? true;
  const list: EmailTemplateList | undefined = useQuery(emailTemplateRefs.listTemplates, enabled ? {} : "skip");
  const create = useMutation(emailTemplateRefs.createTemplate);
  const update = useMutation(emailTemplateRefs.updateTemplate);
  const duplicate = useMutation(emailTemplateRefs.duplicateTemplate);
  const archive = useMutation(emailTemplateRefs.archiveTemplate);
  const share = useMutation(emailTemplateRefs.setTemplateShared);

  // Accept plain string ids so UI code does not depend on Convex id types.
  const createTemplate = (args: TemplateContent) => create(args);
  const updateTemplate = ({ templateId, ...args }: TemplateIdArgs & TemplateContent) =>
    update({ templateId: asTemplateId(templateId), ...args });
  const duplicateTemplate = ({ templateId }: TemplateIdArgs) => duplicate({ templateId: asTemplateId(templateId) });
  const archiveTemplate = ({ templateId }: TemplateIdArgs) => archive({ templateId: asTemplateId(templateId) });
  const setTemplateShared = ({ templateId, shared }: TemplateIdArgs & { shared: boolean }) =>
    share({ templateId: asTemplateId(templateId), shared });

  return {
    isLoading: enabled && list === undefined,
    templates: list?.templates ?? [],
    canManageShared: list?.canManageShared ?? false,
    maxTemplates: list?.maxTemplates ?? 0,
    createTemplate,
    updateTemplate,
    duplicateTemplate,
    archiveTemplate,
    setTemplateShared,
  };
}

/** Single template (null when missing or not visible). */
export function useEmailTemplate(templateId: string | null | undefined) {
  return useQuery(emailTemplateRefs.getTemplate, templateId ? { templateId: asTemplateId(templateId) } : "skip");
}
