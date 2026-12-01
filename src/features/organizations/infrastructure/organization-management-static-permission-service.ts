import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";
import type {
  OrganizationManagementActionKey,
  OrganizationManagementModuleKey,
  OrganizationManagementPermissionService,
} from "@/features/organizations/ports";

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
  tasks: RW,
  demos: RW,
  calendar: { view: true, create: true, edit: true },
};

const policies: Record<AdminProfileKey, PermissionMap> = {
  sales_only: salesCore,
  sales_plus_development: salesCore,
  product_stock_manager: {
    organizations: READ,
  },
  sales_manager: {
    ...salesCore,
    tasks: { ...RW, assign: true },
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

export class OrganizationManagementStaticPermissionService
  implements OrganizationManagementPermissionService
{
  canAccess(
    profileKey: AdminProfileKey,
    moduleKey: OrganizationManagementModuleKey,
    actionKey: OrganizationManagementActionKey = "view",
  ) {
    return policies[profileKey]?.[moduleKey]?.[actionKey] === true;
  }
}
