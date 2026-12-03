import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSISTANT_TOOL_NAMES,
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
  ];
  assert.deepEqual(allowedAssistantTools("sales_only"), salesTools);
  assert.deepEqual(allowedAssistantTools("sales_plus_development"), salesTools);
  assert.deepEqual(allowedAssistantTools("sales_manager"), salesTools);
  assert.deepEqual(allowedAssistantTools("admin"), salesTools);
  // Product/stock managers may view leads but not change them, create tasks or book meetings.
  assert.deepEqual(allowedAssistantTools("product_stock_manager"), [
    "search_leads",
    "get_lead",
    ...readAll,
    ...guidance,
    "show_chart",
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
});

test("every data-changing tool is a known tool, and read tools never need approval", () => {
  for (const tool of WRITE_TOOLS) assert.ok((ASSISTANT_TOOL_NAMES as readonly string[]).includes(tool));
  assert.deepEqual([...WRITE_TOOLS].sort(), ["create_lead", "create_task", "schedule_meeting", "update_lead", "update_task"]);
  assert.equal(assistantCapabilities("admin").createLeads, true);
});
