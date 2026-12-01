import { v } from "convex/values";

// Modules that can send bulk email from a selection of their records.
export type BulkEmailModule = "tasks" | "leads" | "deals" | "organizations" | "contacts" | "demos" | "quotes";

export const bulkEmailModuleValidator = v.union(
  v.literal("tasks"),
  v.literal("leads"),
  v.literal("deals"),
  v.literal("organizations"),
  v.literal("contacts"),
  v.literal("demos"),
  v.literal("quotes"),
);
