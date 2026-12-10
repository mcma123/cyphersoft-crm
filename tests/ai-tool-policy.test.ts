import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSISTANT_TOOL_NAMES,
  EXTERNAL_EFFECT_TOOLS,
  WRITE_TOOLS,
  allowedAssistantTools,
  assistantCapabilities,
  isToolAllowed,
} from "../convex/ai/toolPolicy.lib.ts";
import { canViewLeads } from "../convex/leadAccess.lib.ts";
import { canAssignLeads } from "../convex/leadOwnership.lib.ts";
import { canAccessOrganizationManagementModule } from "../convex/organizationManagementPolicy.lib.ts";

const ROLES = ["sales_only", "sales_plus_development", "product_stock_manager", "sales_manager", "admin"];

test("each role gets exactly the expected tools", () => {
  const guidance = ["get_help_article", "show_me"];
  const readAll = ["search_crm", "list_records", "get_record", "get_overview", "get_activity"];
  const leadHunter = ["lead_hunter_searches", "lead_hunter_count", "lead_hunter_search", "lead_hunter_import"];
  const conversations = ["search_conversations", "get_conversation", "update_conversation"];
  const social = ["list_social", "get_social_post", "save_social_post", "publish_social_post"];
  const automations = ["list_automations", "get_automation", "save_automation", "change_automation_status"];
  const messages = ["list_chat_channels", "read_chat", "send_chat_message"];
  const salesTools = [
    "search_leads",
    "get_lead",
    "create_lead",
    "update_lead",
    "search_tasks",
    "create_task",
    "update_task",
    "schedule_meeting",
    "get_calendar",
    ...readAll,
    ...guidance,
    "show_chart",
    ...leadHunter,
    ...conversations,
  ];
  const withAutomations = [...salesTools, ...automations, ...messages];
  const managerTools = [...salesTools, ...social, ...automations, ...messages];
  assert.deepEqual(allowedAssistantTools("sales_only"), withAutomations);
  assert.deepEqual(allowedAssistantTools("sales_plus_development"), withAutomations);
  // Social Media is for admins and sales managers only (social.ts canUseSocial).
  assert.deepEqual(allowedAssistantTools("sales_manager"), managerTools);
  assert.deepEqual(allowedAssistantTools("admin"), managerTools);
  // Product/stock managers may view leads but not change them, create tasks or book meetings.
  assert.deepEqual(allowedAssistantTools("product_stock_manager"), [
    "search_leads",
    "get_lead",
    ...readAll,
    ...guidance,
    "show_chart",
    ...leadHunter,
    ...automations,
    ...messages,
  ]);
});

test("unknown or tampered roles only get guidance and the self-checking read tools", () => {
  for (const role of ["", "superuser", "Admin", "admin ", "__proto__"]) {
    assert.deepEqual(
      allowedAssistantTools(role),
      ["search_crm", "list_records", "get_record", "get_overview", "get_activity", "get_help_article", "show_me"],
      role,
    );
  }
});

test("tool access matches the CRM's own permission rules for every role and tool", () => {
  for (const role of ROLES) {
    const viewLeads = canViewLeads(role);
    const expected: Record<string, boolean> = {
      search_leads: viewLeads,
      get_lead: viewLeads,
      create_lead: viewLeads && canAssignLeads(role),
      update_lead: viewLeads && canAssignLeads(role),
      search_tasks: canAccessOrganizationManagementModule(role, "tasks", "view"),
      create_task: canAccessOrganizationManagementModule(role, "tasks", "create"),
      update_task: canAccessOrganizationManagementModule(role, "tasks", "edit"),
      schedule_meeting: viewLeads && canAccessOrganizationManagementModule(role, "calendar", "edit"),
      get_calendar: canAccessOrganizationManagementModule(role, "calendar", "view"),
      search_crm: true,
      list_records: true,
      get_record: true,
      get_overview: true,
      get_activity: true,
      get_help_article: true,
      show_me: true,
      show_chart: viewLeads || canAccessOrganizationManagementModule(role, "tasks", "view"),
      lead_hunter_searches: true,
      lead_hunter_count: true,
      lead_hunter_search: true,
      lead_hunter_import: true,
      search_conversations: role !== "product_stock_manager",
      get_conversation: role !== "product_stock_manager",
      update_conversation: role !== "product_stock_manager",
      list_social: role === "admin" || role === "sales_manager",
      get_social_post: role === "admin" || role === "sales_manager",
      save_social_post: role === "admin" || role === "sales_manager",
      publish_social_post: role === "admin" || role === "sales_manager",
      list_automations: true,
      get_automation: true,
      save_automation: true,
      change_automation_status: true,
      list_chat_channels: true,
      read_chat: true,
      send_chat_message: true,
    };
    for (const tool of ASSISTANT_TOOL_NAMES) {
      assert.equal(isToolAllowed(role, tool), expected[tool], `${role} → ${tool}`);
    }
  }
});

test("a salesperson is refused tools outside their role", () => {
  assert.equal(isToolAllowed("sales_only", "delete_leads"), false);
  assert.equal(isToolAllowed("sales_only", "manage_users"), false);
  assert.equal(isToolAllowed("sales_only", "change_settings"), false);
  assert.equal(isToolAllowed("product_stock_manager", "create_lead"), false);
  assert.equal(isToolAllowed("product_stock_manager", "update_lead"), false);
  assert.equal(isToolAllowed("product_stock_manager", "update_task"), false);
  assert.equal(isToolAllowed("product_stock_manager", "schedule_meeting"), false);
  assert.equal(isToolAllowed("sales_only", "publish_social_post"), false);
  assert.equal(isToolAllowed("sales_only", "list_social"), false);
  assert.equal(isToolAllowed("product_stock_manager", "get_conversation"), false);
  assert.equal(isToolAllowed("superuser", "lead_hunter_search"), false);
  assert.equal(isToolAllowed("superuser", "send_chat_message"), false);
});

test("every data-changing tool is a known tool, and read tools never need approval", () => {
  for (const tool of WRITE_TOOLS) assert.ok((ASSISTANT_TOOL_NAMES as readonly string[]).includes(tool));
  assert.deepEqual([...WRITE_TOOLS].sort(), [
    "change_automation_status",
    "create_lead",
    "create_task",
    "lead_hunter_import",
    "lead_hunter_search",
    "publish_social_post",
    "save_automation",
    "save_social_post",
    "schedule_meeting",
    "send_chat_message",
    "update_conversation",
    "update_lead",
    "update_task",
  ]);
  // Anything that spends money or publishes outside the CRM must also need approval.
  for (const tool of EXTERNAL_EFFECT_TOOLS) assert.ok(WRITE_TOOLS.has(tool), tool);
  assert.equal(assistantCapabilities("admin").createLeads, true);
});
