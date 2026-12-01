import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";
import type {
  SchoolManagementActionKey,
  SchoolManagementModuleKey,
  SchoolManagementPermissionService,
} from "@/features/schools/ports";

type PermissionMap = Partial<
  Record<SchoolManagementModuleKey, Partial<Record<SchoolManagementActionKey, boolean>>>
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
  schools: { ...RW, assign: true },
  "school-contacts": RW,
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
    schools: READ,
  },
  sales_manager: {
    ...salesCore,
    tasks: { ...RW, assign: true },
  },
  admin: {
    schools: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "school-contacts": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    organogram: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    contacts: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "qualified-leads": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    tasks: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    demos: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    calendar: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
  },
};

export class SchoolManagementStaticPermissionService
  implements SchoolManagementPermissionService
{
  canAccess(
    profileKey: AdminProfileKey,
    moduleKey: SchoolManagementModuleKey,
    actionKey: SchoolManagementActionKey = "view",
  ) {
    return policies[profileKey]?.[moduleKey]?.[actionKey] === true;
  }
}
