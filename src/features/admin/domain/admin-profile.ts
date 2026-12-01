export const adminProfileKeys = [
  "sales_only",
  "sales_plus_development",
  "product_stock_manager",
  "sales_manager",
  "admin",
] as const;

export type AdminProfileKey = (typeof adminProfileKeys)[number];

export type AdminProfile = {
  key: AdminProfileKey;
  label: string;
  description: string;
};

export const adminProfiles: Record<AdminProfileKey, AdminProfile> = {
  sales_only: {
    key: "sales_only",
    label: "Sales Only",
    description: "Standard sales access without development or admin privileges.",
  },
  sales_plus_development: {
    key: "sales_plus_development",
    label: "Sales + Development",
    description: "Sales access with additional development and AI clinic tools.",
  },
  product_stock_manager: {
    key: "product_stock_manager",
    label: "Product / Stock Manager",
    description: "Inventory-focused access with limited sales visibility.",
  },
  sales_manager: {
    key: "sales_manager",
    label: "Sales Manager",
    description: "Expanded sales oversight with approval capabilities.",
  },
  admin: {
    key: "admin",
    label: "Admin",
    description: "Workspace-wide administrative access.",
  },
};

export function isAdminProfile(profileKey: AdminProfileKey) {
  return profileKey === "admin";
}
