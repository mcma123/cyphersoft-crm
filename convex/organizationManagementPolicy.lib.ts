// Organization-management permission table (profile -> module -> action). Import-free so Node
// tests and other .lib.ts rules (e.g. the AI assistant tool policy) can use the same table.

export type OrganizationManagementModuleKey =
  | "organizations"
  | "organization-contacts"
  | "organogram"
  | "contacts"
  | "qualified-leads"
  | "tasks"
  | "demos"
  | "calendar";

export type OrganizationManagementActionKey = "view" | "create" | "edit" | "delete" | "export" | "assign";

type PermissionMap = Partial<
  Record<OrganizationManagementModuleKey, Partial<Record<OrganizationManagementActionKey, boolean>>>
>;

const READ = {
  view: true,
  export: true,
} as const;

const RW = {
  view: true,
  create: true,
  edit: true,
  export: true,
} as const;

const salesCore: PermissionMap = {
  organizations: { ...RW, assign: true },
  "organization-contacts": RW,
  organogram: { view: true },
  contacts: RW,
  "qualified-leads": RW,
  tasks: { ...RW, delete: true },
  demos: RW,
  calendar: { view: true, create: true, edit: true },
};

const organizationManagementPolicies: Record<string, PermissionMap> = {
  sales_only: salesCore,
  sales_plus_development: salesCore,
  product_stock_manager: {
    organizations: READ,
  },
  sales_manager: {
    ...salesCore,
    tasks: { ...RW, delete: true, assign: true },
  },
  admin: {
    organizations: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "organization-contacts": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    organogram: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    contacts: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "qualified-leads": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    tasks: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    demos: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    calendar: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
  },
};

export function canAccessOrganizationManagementModule(
  profileKey: string,
  moduleKey: OrganizationManagementModuleKey,
  actionKey: OrganizationManagementActionKey = "view",
) {
  return organizationManagementPolicies[profileKey]?.[moduleKey]?.[actionKey] === true;
}
