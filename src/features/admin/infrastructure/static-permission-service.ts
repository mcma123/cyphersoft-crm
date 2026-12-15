import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";
import {
  canAccess as canPolicyAccess,
  type AdminActionKey,
  type AdminModuleKey,
  type PermissionPolicy,
} from "@/features/admin/domain/permission-policy";
import type { PermissionService } from "@/features/admin/ports/permission-service";

type ModulePermissionMap = PermissionPolicy["modules"];

const FULL = {
  view: true,
  create: true,
  edit: true,
  delete: true,
  export: true,
  assign: true,
  approve: true,
  manage_settings: true,
} as const;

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

const salesCore: ModulePermissionMap = {
  dashboard: { view: true },
  organizations: { ...RW, assign: true },
  "organization-contacts": RW,
  organogram: { view: true },
  contacts: RW,
  leads: { ...RW, delete: true, assign: true },
  "qualified-leads": RW,
  deals: { ...RW, delete: true },
  forecast: { view: true, edit: true },
  quotes: { ...RW, delete: true, approve: false },
  activity: RW,
  demos: RW,
  tasks: { ...RW, delete: true },
  calendar: { view: true, create: true, edit: true },
  products: READ,
  reports: { view: true },
  "lead-intelligence": { view: true },
  "lead-hunter": { view: true, create: true },
  conversations: { view: true, edit: true },
  automations: { view: true, create: true, edit: true },
  messages: { view: true, create: true, edit: true },
  emails: RW,
  whatsapp: RW,
  settings: { view: true },
};

const policies: Record<AdminProfileKey, PermissionPolicy> = {
  sales_only: {
    profileKey: "sales_only",
    modules: salesCore,
  },
  sales_plus_development: {
    profileKey: "sales_plus_development",
    modules: {
      ...salesCore,
      "dev-work": RW,
    },
  },
  product_stock_manager: {
    profileKey: "product_stock_manager",
    modules: {
      dashboard: { view: true },
      products: FULL,
      stock: FULL,
      reports: { view: true, export: true },
      "lead-intelligence": { view: true },
      "lead-hunter": { view: true, create: true },
      automations: { view: true, create: true, edit: true },
      messages: { view: true, create: true, edit: true },
      emails: { view: true },
      whatsapp: { view: true },
      settings: { view: true },
      activity: RW,
      deals: READ,
      forecast: READ,
      leads: READ,
      organizations: READ,
    },
  },
  sales_manager: {
    profileKey: "sales_manager",
    modules: {
      ...salesCore,
      leads: FULL,
      deals: FULL,
      quotes: { ...FULL, approve: true },
      reports: RW,
      products: { ...RW, delete: true },
      stock: RW,
      forecast: { view: true, edit: true, approve: true },
      activity: RW,
      tracker: { ...RW, delete: true },
      social: FULL,
    },
  },
  admin: {
    profileKey: "admin",
    modules: {
      ...(Object.fromEntries(
        [
          "dashboard",
          "organizations",
          "organization-contacts",
          "organogram",
          "contacts",
          "leads",
          "qualified-leads",
          "deals",
          "forecast",
          "quotes",
          "activity",
          "demos",
          "tasks",
          "calendar",
          "products",
          "stock",
          "reports",
          "lead-intelligence",
          "lead-hunter",
          "conversations",
          "social",
          "automations",
          "messages",
          "dev-work",
          "emails",
          "whatsapp",
          "settings",
          "admin",
          "audit-logs",
          "owner",
        ].map((moduleKey) => [moduleKey, FULL]),
      ) as ModulePermissionMap),
      // Admins can edit the sales manager's Tracker (set priorities, remove or add tasks).
      tracker: { ...RW, delete: true },
    },
  },
};

export class StaticPermissionService implements PermissionService {
  getPolicy(profileKey: AdminProfileKey) {
    return policies[profileKey];
  }

  canAccess(
    profileKey: AdminProfileKey,
    moduleKey: AdminModuleKey,
    actionKey: AdminActionKey = "view",
  ) {
    return canPolicyAccess(this.getPolicy(profileKey), moduleKey, actionKey);
  }
}
