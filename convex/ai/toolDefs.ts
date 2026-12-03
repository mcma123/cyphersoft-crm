// AI assistant tool definitions. Each tool runs as the reply's server-derived user (toolUserId) and
// calls a server function that re-checks permission. Tools that change data need the user's approval
// (needsApproval) before they run; the chat shows those as confirmation cards.

import { createTool, type ToolCtx } from "@convex-dev/agent";
import type { Tool } from "ai";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { internal } from "../_generated/api";
import { CHART_KINDS } from "./charts.lib";
import { helpTargetIds } from "./helpArticles.lib";
import { toolUserId } from "./toolAccess";
import { requestKeyForToolCall, toolFailureFromMessage, type ToolFailure } from "./toolResults.lib";

const TASK_TYPES = ["Call", "Email", "WhatsApp", "Meeting", "Admin", "Proposal", "Follow-up"] as const;
const TASK_PRIORITIES = ["Low", "Medium", "High", "Urgent"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Turn a refusal or failure into a result the model can explain, instead of a crashed reply. */
function failure(error: unknown): ToolFailure {
  return toolFailureFromMessage(
    error instanceof ConvexError && typeof error.data === "string" ? error.data : null,
  );
}

async function attempt<T>(run: () => Promise<T>): Promise<({ ok: true } & T) | ToolFailure> {
  try {
    return { ok: true, ...(await run()) };
  } catch (error) {
    return failure(error);
  }
}

export const searchLeadsTool: Tool = createTool({
  description:
    "Find leads by company, contact name, email, phone, owner or tag. Returns up to 5 matches with their leadId. Use this before acting on a lead the user names loosely.",
  inputSchema: z.object({
    query: z.string().min(2).max(120).describe("Words to search for, e.g. a company or person name"),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runQuery(internal.ai.crmTools.searchLeads, { userId: toolUserId(ctx), query: input.query })),
});

export const getLeadTool: Tool = createTool({
  description: "Get one lead's details and its latest notes by leadId.",
  inputSchema: z.object({ leadId: z.string().min(1).max(64) }),
  execute: (ctx: ToolCtx, input) =>
    attempt(async () => ({
      lead: await ctx.runQuery(internal.ai.crmTools.getLead, { userId: toolUserId(ctx), leadId: input.leadId }),
    })),
});

export const createLeadTool: Tool = createTool({
  description:
    "Create a new lead. Requires first name, last name, company and email. The user must approve before it is saved. Leave leadOwner empty to make the current user the owner.",
  inputSchema: z.object({
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    company: z.string().min(1).max(160),
    email: z.string().email().max(200),
    phone: z.string().max(40).optional(),
    mobile: z.string().max(40).optional(),
    title: z.string().max(120).optional().describe("Job title"),
    leadSource: z.string().max(80).optional(),
    industry: z.string().max(80).optional(),
    state: z.string().max(80).optional().describe("Province / region"),
    description: z.string().max(2000).optional(),
    leadOwner: z.string().max(120).optional().describe("Full name of the CRM user who should own the lead"),
  }),
  needsApproval: true,
  execute: (ctx: ToolCtx, input) =>
    attempt(async () => ({
      lead: await ctx.runMutation(internal.ai.crmTools.createLead, { userId: toolUserId(ctx), ...input }),
    })),
});

export const createTaskTool: Tool = createTool({
  description:
    "Create a task, optionally linked to a lead (pass its leadId). The user must approve before it is saved. Leave ownerName empty to assign it to the current user.",
  inputSchema: z.object({
    title: z.string().min(1).max(200),
    type: z.enum(TASK_TYPES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueDate: z.string().regex(DATE).describe("YYYY-MM-DD"),
    dueTime: z.string().regex(TIME).optional().describe("HH:MM, 24-hour"),
    description: z.string().max(2000).optional(),
    leadId: z.string().max(64).optional().describe("Link the task to this lead"),
    ownerName: z.string().max(120).optional().describe("Full name of the CRM user to assign"),
  }),
  needsApproval: true,
  execute: (ctx: ToolCtx, { leadId, ...input }) =>
    attempt(async () => ({
      task: await ctx.runMutation(internal.ai.crmTools.createTask, {
        userId: toolUserId(ctx),
        ...input,
        linkedEntityType: leadId ? "lead" : "internal",
        linkedEntityId: leadId,
      }),
    })),
});

export const scheduleMeetingTool: Tool = createTool({
  description:
    "Book a Google Meet meeting with a lead (by leadId) on the user's own Google Calendar, inviting the lead by email, and add a note on the lead. Date and time are in the company time zone. The user must approve before it is booked.",
  inputSchema: z.object({
    leadId: z.string().min(1).max(64),
    date: z.string().regex(DATE).describe("YYYY-MM-DD"),
    time: z.string().regex(TIME).describe("HH:MM, 24-hour, company time zone"),
    durationMinutes: z
      .union([z.literal(15), z.literal(30), z.literal(45), z.literal(60), z.literal(90)])
      .default(30),
    notes: z.string().max(1000).optional().describe("Agenda or notes for the invitation"),
  }),
  needsApproval: true,
  execute: (ctx: ToolCtx, input, options) =>
    attempt(async () => ({
      meeting: await ctx.runAction(internal.ai.meetingActions.scheduleLeadMeeting, {
        userId: toolUserId(ctx),
        ...input,
        requestKey: requestKeyForToolCall(options.toolCallId),
      }),
    })),
});

export const showChartTool: Tool = createTool({
  description:
    "Show a chart in the chat. Options: pipeline_by_stage (open deals per stage, with value), leads_by_source, leads_by_status, tasks_by_status, tasks_due_next_7_days. Uses the same visibility as the dashboard. After showing it, summarise the key numbers in one or two sentences.",
  inputSchema: z.object({
    chart: z.enum(CHART_KINDS),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(async () => ({
      chart: await ctx.runQuery(internal.ai.charts.buildChart, { userId: toolUserId(ctx), chart: input.chart }),
    })),
});

export const getHelpArticleTool: Tool = createTool({
  description:
    "Look up step-by-step help for using the CRM (\"how do I…\"). Returns matching articles the user is allowed to use, with exact button names. Reply with the steps in your own short words. When an article has showMe, the chat already shows a \"Take me there\" button under your answer, so mention it instead of asking whether to open the page.",
  inputSchema: z.object({
    question: z.string().min(2).max(300).describe("What the user wants to do"),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runQuery(internal.ai.help.findArticles, { userId: toolUserId(ctx), question: input.question })),
});

export const showMeTool: Tool = createTool({
  description: `Open the right page and highlight a button, when the user asks to be shown where something is and no help article covered it. Known targets: ${helpTargetIds().join(", ")}.`,
  inputSchema: z.object({ target: z.string().min(2).max(60) }),
  execute: (ctx: ToolCtx, input) =>
    attempt(async () => {
      const result = await ctx.runQuery(internal.ai.help.resolveTarget, { userId: toolUserId(ctx), target: input.target });
      if (!result.found) throw new ConvexError("I can't show that on screen for your role.");
      return { route: result.route, target: result.target, label: result.label };
    }),
});

export const searchTasksTool: Tool = createTool({
  description:
    "Find tasks by title, linked lead/company, contact or owner. Returns up to 5 with their taskId, due date and time. With an empty query, returns the most recently updated open tasks. Use this before editing a task the user names loosely.",
  inputSchema: z.object({
    query: z.string().max(120).describe("Words from the task title or what it's linked to; may be empty"),
    scope: z.enum(["mine", "team", "all"]).optional().describe("mine (default), team (other people's) or all, like the Tasks tabs"),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(() =>
      ctx.runQuery(internal.ai.crmEdits.searchTasks, { userId: toolUserId(ctx), query: input.query, scope: input.scope }),
    ),
});

export const updateTaskTool: Tool = createTool({
  description:
    "Edit an existing task by taskId: title, description, type, priority, status (e.g. Done), due date, due time, or owner. Only pass the fields to change. Pass dueTime as an empty string to remove the time. The user must approve before it is saved.",
  inputSchema: z.object({
    taskId: z.string().min(1).max(64),
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    type: z.enum(TASK_TYPES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    status: z.enum(["To Do", "In Progress", "Waiting", "Done"]).optional(),
    dueDate: z.string().regex(DATE).optional().describe("YYYY-MM-DD"),
    dueTime: z
      .union([z.string().regex(TIME), z.literal("")])
      .optional()
      .describe("HH:MM, 24-hour; empty string removes the time"),
    ownerName: z.string().max(120).optional().describe("Full name of the CRM user to reassign to"),
  }),
  needsApproval: true,
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runMutation(internal.ai.crmEdits.updateTask, { userId: toolUserId(ctx), ...input })),
});

export const updateLeadTool: Tool = createTool({
  description:
    "Edit an existing lead by leadId: name, company, email, phone, mobile, job title, source, status, industry, region (state), street address, tag, or Lead Owner. Only pass the fields to change. The user must approve before it is saved. Notes are added with the lead's notes, not here.",
  inputSchema: z.object({
    leadId: z.string().min(1).max(64),
    firstName: z.string().min(1).max(80).optional(),
    lastName: z.string().min(1).max(80).optional(),
    company: z.string().min(1).max(160).optional(),
    email: z.string().email().max(200).optional(),
    phone: z.string().max(40).optional(),
    mobile: z.string().max(40).optional(),
    title: z.string().max(120).optional().describe("Job title"),
    leadSource: z.string().max(80).optional(),
    leadStatus: z.string().max(80).optional(),
    industry: z.string().max(80).optional(),
    state: z.string().max(80).optional().describe("Province / region"),
    streetAddress: z.string().max(200).optional(),
    tag: z.string().max(80).optional(),
    leadOwner: z.string().max(120).optional().describe("Full name of the CRM user who should own the lead"),
  }),
  needsApproval: true,
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runMutation(internal.ai.crmEdits.updateLead, { userId: toolUserId(ctx), ...input })),
});

// ---------------------------------------------------------------------------------------------
// Read-only lookups across modules (no approval; each re-checks the user's module permissions).

export const getCalendarTool: Tool = createTool({
  description:
    "Get calendar entries (meetings, demos, blocked time and task reminders) for a date range, like the Calendar page. Defaults to today and the user's own calendar. Use for \"what's on my calendar\", \"am I free on Friday\", \"what meetings does Sam have this week\".",
  inputSchema: z.object({
    from: z.string().regex(DATE).optional().describe("YYYY-MM-DD, company time zone; default today"),
    to: z.string().regex(DATE).optional().describe("YYYY-MM-DD; default same as from; at most 31 days"),
    owner: z.string().max(120).optional().describe("\"me\" (default), \"all\", or a person's full name"),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runQuery(internal.ai.readTools.getCalendar, { userId: toolUserId(ctx), ...input })),
});

export const searchCrmTool: Tool = createTool({
  description:
    "Search the whole CRM (leads, deals, organizations, contacts, quotes, invoices, delivery notes, tasks, demos, products) by name, number, email or phone. Returns ids and links. Use get_record for details.",
  inputSchema: z.object({ query: z.string().min(2).max(100) }),
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runQuery(internal.ai.readTools.searchEverything, { userId: toolUserId(ctx), query: input.query })),
});

export const listRecordsTool: Tool = createTool({
  description:
    "List records from one module with simple filters: deals (status/stage, owner), quotes and invoices (status), organizations, contacts, demos (date range, status; default next 30 days), products, stock (lowStockOnly), emails (sent log; date range, status) and whatsapp (sent messages). Returns a total and up to 25 rows with links. Visibility matches the user's screens.",
  inputSchema: z.object({
    module: z.enum(["deals", "quotes", "invoices", "organizations", "contacts", "demos", "products", "stock", "emails", "whatsapp"]),
    status: z.string().max(60).optional().describe("Text to match in status or stage, e.g. \"Quote Sent\", \"Paid\", \"Scheduled\", \"failed\""),
    owner: z.string().max(120).optional().describe("\"me\" or part of an owner's name"),
    from: z.string().regex(DATE).optional(),
    to: z.string().regex(DATE).optional(),
    lowStockOnly: z.boolean().optional(),
    limit: z.number().int().min(1).max(25).optional(),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runQuery(internal.ai.readTools.listRecords, { userId: toolUserId(ctx), ...input })),
});

export const getRecordTool: Tool = createTool({
  description: "Get the details of one record by type and id (ids come from search_crm, list_records or earlier results).",
  inputSchema: z.object({
    type: z.enum(["deal", "quote", "invoice", "organization", "contact", "demo", "product", "task", "lead"]),
    id: z.string().min(1).max(64),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(async () => ({
      record: await ctx.runQuery(internal.ai.readTools.getRecord, { userId: toolUserId(ctx), ...input }),
    })),
});

export const getOverviewTool: Tool = createTool({
  description:
    "Get the Home dashboard numbers: total and new leads, qualified leads, active deals and pipeline value, won/lost deals, upcoming meetings and overdue tasks (team-wide for managers/admins, own records otherwise).",
  inputSchema: z.object({}),
  execute: (ctx: ToolCtx) =>
    attempt(() => ctx.runQuery(internal.ai.readTools.getOverview, { userId: toolUserId(ctx) })),
});

export const getActivityTool: Tool = createTool({
  description:
    "Get activity totals for a period: calls, demos booked/given, emails and WhatsApp sent, quotes created/approved, deals created, meetings booked/completed. Defaults to this month for the user; administrators can ask about another person.",
  inputSchema: z.object({
    from: z.string().regex(DATE).optional(),
    to: z.string().regex(DATE).optional(),
    person: z.string().max(120).optional().describe("\"me\" (default) or a person's full name (administrators only)"),
  }),
  execute: (ctx: ToolCtx, input) =>
    attempt(() => ctx.runQuery(internal.ai.readTools.getActivity, { userId: toolUserId(ctx), ...input })),
});
