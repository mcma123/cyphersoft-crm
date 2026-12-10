// Which AI assistant tools a role receives. Import-free apart from other import-free .lib rules, so
// Node tests can load it. Built from the same permission rules the CRM screens use, so the assistant
// can never be handed a tool for something the user could not do themselves.
//
// This is the first of two guards: every tool's server function also re-checks the user's permission
// (by user id) before reading or writing anything.

import { canViewLeads } from "../leadAccess.lib.ts";
import { canAssignLeads } from "../leadOwnership.lib.ts";
import { canAccessOrganizationManagementModule } from "../organizationManagementPolicy.lib.ts";

export const ASSISTANT_TOOL_NAMES = [
  "search_leads",
  "get_lead",
  "create_lead",
  "update_lead",
  "search_tasks",
  "create_task",
  "update_task",
  "schedule_meeting",
  "get_calendar",
  "search_crm",
  "list_records",
  "get_record",
  "get_overview",
  "get_activity",
  "get_help_article",
  "show_me",
  "show_chart",
  "lead_hunter_searches",
  "lead_hunter_count",
  "lead_hunter_search",
  "lead_hunter_import",
  "search_conversations",
  "get_conversation",
  "update_conversation",
  "list_social",
  "get_social_post",
  "save_social_post",
  "publish_social_post",
  "list_automations",
  "get_automation",
  "save_automation",
  "change_automation_status",
  "list_chat_channels",
  "read_chat",
  "send_chat_message",
] as const;

export type AssistantToolName = (typeof ASSISTANT_TOOL_NAMES)[number];

/** Tools that change CRM data. Each one asks the user to approve before it runs. */
export const WRITE_TOOLS: ReadonlySet<AssistantToolName> = new Set([
  "create_lead",
  "update_lead",
  "create_task",
  "update_task",
  "schedule_meeting",
  "lead_hunter_search",
  "lead_hunter_import",
  "update_conversation",
  "save_social_post",
  "publish_social_post",
  "save_automation",
  "change_automation_status",
  "send_chat_message",
]);

/** Write tools that spend money or publish outside the CRM; their cards say so plainly. */
export const EXTERNAL_EFFECT_TOOLS: ReadonlySet<AssistantToolName> = new Set([
  "lead_hunter_search",
  "publish_social_post",
  "save_automation",
  "change_automation_status",
]);

/** Roles the CRM knows. Modules open to "every user" are still limited to these, never to unknown roles. */
const KNOWN_ROLES = new Set(["sales_only", "sales_plus_development", "product_stock_manager", "sales_manager", "admin"]);

export type AssistantCapabilities = {
  viewLeads: boolean;
  /** Create and edit leads (leads.ts requireLeadEditor). */
  createLeads: boolean;
  viewTasks: boolean;
  createTasks: boolean;
  editTasks: boolean;
  viewCalendar: boolean;
  scheduleMeetings: boolean;
  /** Lead Hunter (leadHunterAccess.ts: every active user). */
  leadHunter: boolean;
  /** Conversations (conversations.ts: every active user; the screen is hidden from stock managers). */
  conversations: boolean;
  /** Social Media (social.ts canUseSocial: admins and sales managers). */
  social: boolean;
  /** Automations (automations.ts: anyone builds drafts; approvers switch on). */
  automations: boolean;
  /** Team Messages (chat.ts: every active user; channel visibility checked per channel). */
  messages: boolean;
};

export function assistantCapabilities(profileKey: string): AssistantCapabilities {
  const viewLeads = canViewLeads(profileKey);
  return {
    viewLeads,
    // Same rule as leads.ts requireLeadEditor: view + write (write = may assign leads).
    createLeads: viewLeads && canAssignLeads(profileKey),
    viewTasks: canAccessOrganizationManagementModule(profileKey, "tasks", "view"),
    createTasks: canAccessOrganizationManagementModule(profileKey, "tasks", "create"),
    editTasks: canAccessOrganizationManagementModule(profileKey, "tasks", "edit"),
    viewCalendar: canAccessOrganizationManagementModule(profileKey, "calendar", "view"),
    // Booking a meeting for a lead needs calendar edit (calendar.ts requireCalendarActorById "edit")
    // and permission to read the lead.
    scheduleMeetings:
      viewLeads && canAccessOrganizationManagementModule(profileKey, "calendar", "edit"),
    leadHunter: KNOWN_ROLES.has(profileKey),
    conversations: KNOWN_ROLES.has(profileKey) && profileKey !== "product_stock_manager",
    social: profileKey === "admin" || profileKey === "sales_manager",
    automations: KNOWN_ROLES.has(profileKey),
    messages: KNOWN_ROLES.has(profileKey),
  };
}

const TOOL_RULES: Record<AssistantToolName, (c: AssistantCapabilities) => boolean> = {
  search_leads: (c) => c.viewLeads,
  get_lead: (c) => c.viewLeads,
  create_lead: (c) => c.createLeads,
  update_lead: (c) => c.createLeads,
  search_tasks: (c) => c.viewTasks,
  create_task: (c) => c.createTasks,
  update_task: (c) => c.editTasks,
  schedule_meeting: (c) => c.scheduleMeetings,
  get_calendar: (c) => c.viewCalendar,
  // Read tools that span modules: every module inside them re-checks its own view permission, so
  // they are offered to all roles and return only what the user's screens would show.
  search_crm: () => true,
  list_records: () => true,
  get_record: () => true,
  get_overview: () => true,
  get_activity: () => true,
  // Guidance is role-filtered inside the tool (articles for modules the user can open).
  get_help_article: () => true,
  show_me: () => true,
  // Each chart re-checks its own data permission; offer the tool when any chart is possible.
  show_chart: (c) => c.viewLeads || c.viewTasks,
  lead_hunter_searches: (c) => c.leadHunter,
  lead_hunter_count: (c) => c.leadHunter,
  lead_hunter_search: (c) => c.leadHunter,
  lead_hunter_import: (c) => c.leadHunter,
  search_conversations: (c) => c.conversations,
  get_conversation: (c) => c.conversations,
  update_conversation: (c) => c.conversations,
  list_social: (c) => c.social,
  get_social_post: (c) => c.social,
  save_social_post: (c) => c.social,
  publish_social_post: (c) => c.social,
  list_automations: (c) => c.automations,
  get_automation: (c) => c.automations,
  save_automation: (c) => c.automations,
  // Owners send for approval and pause; only approvers switch on or send back (checked server-side).
  change_automation_status: (c) => c.automations,
  list_chat_channels: (c) => c.messages,
  read_chat: (c) => c.messages,
  send_chat_message: (c) => c.messages,
};

/** The tool names this role may be given, in a stable order. Unknown roles get guidance only. */
export function allowedAssistantTools(profileKey: string): AssistantToolName[] {
  const capabilities = assistantCapabilities(profileKey);
  return ASSISTANT_TOOL_NAMES.filter((name) => TOOL_RULES[name](capabilities));
}

export function isToolAllowed(profileKey: string, toolName: string) {
  return (allowedAssistantTools(profileKey) as string[]).includes(toolName);
}
