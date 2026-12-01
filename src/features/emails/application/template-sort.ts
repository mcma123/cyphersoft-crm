import {
  NAME_OPTION,
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  type ListSort,
  type SortAccessors,
  type SortOption,
} from "../../../../convex/listSort.lib";
import type { EmailTemplateSummary } from "../../../../convex/emailTemplates.lib";

export const LAST_USED_OPTION: SortOption = { key: "lastUsedAt", label: "Last used", kind: "date", defaultDir: "desc" };

export const TEMPLATE_SORT_OPTIONS: readonly SortOption[] = [
  RECENTLY_UPDATED_OPTION,
  NAME_OPTION,
  LAST_USED_OPTION,
  RECENTLY_ADDED_OPTION,
];

export const DEFAULT_TEMPLATE_SORT: ListSort = { key: "updatedAt", dir: "desc" };
export const TEMPLATE_SORT_STORAGE_KEY = "cyphersoft:emails:templates:sort:v1";

export const templateSortAccessors: SortAccessors<EmailTemplateSummary> = {
  updatedAt: (template) => template.updatedAt,
  name: (template) => template.name,
  lastUsedAt: (template) => template.lastUsedAt,
  createdAt: (template) => template.createdAt,
};

export type TemplateScope = "all" | "mine" | "shared";

export function filterTemplates(templates: EmailTemplateSummary[], scope: TemplateScope, search: string) {
  const needle = search.trim().toLowerCase();
  return templates.filter((template) => {
    if (scope === "mine" && !template.isMine) return false;
    if (scope === "shared" && !template.shared) return false;
    if (!needle) return true;
    return [template.name, template.subject, template.body, template.ownerName].some((value) =>
      value.toLowerCase().includes(needle),
    );
  });
}
