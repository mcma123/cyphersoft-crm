// Data for the AI assistant's charts. Each chart checks the module permission for the user and uses the
// same visibility as the dashboard (admins and sales managers see all records, others their own).

import { ConvexError, v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { canonicalDealStage } from "../forecastShared";
import { canSeeAllRecords, isOpenDeal, scopeRecords } from "../dashboard";
import { canViewDeals } from "../dealAccess.lib";
import { isDealPipelineVisible } from "../dealVisibility.lib";
import { canViewLeads } from "../leadAccess.lib";
import { canAccessOrganizationManagementModule } from "../organizationManagementPolicy.lib";
import { isRecordArchived } from "../recordArchive.lib";
import { defaultWorkspaceSettings } from "../adminSettings";
import { describeNow } from "./instructions.lib";
import { CHART_KINDS, dueDateBuckets, groupForChart, type ChartSpec } from "./charts.lib";
import { requireAssistantTool } from "./toolAccess";

const SCAN_LIMIT = 10_000;

export const buildChart = internalQuery({
  args: { userId: v.id("users"), chart: v.union(...CHART_KINDS.map((kind) => v.literal(kind))) },
  handler: async (ctx, { userId, chart }): Promise<ChartSpec> => {
    const user = await requireAssistantTool(ctx, userId, "show_chart");
    const scopeNote = canSeeAllRecords(user) ? "All records" : "Records you own";

    if (chart === "pipeline_by_stage") {
      if (!canViewDeals(user.profileKey)) throw new ConvexError("Your role can't view deals.");
      const deals = scopeRecords(user, await ctx.db.query("crm_deals").take(SCAN_LIMIT)).filter(
        (deal) => !isRecordArchived(deal) && isDealPipelineVisible(deal) && isOpenDeal(deal),
      );
      const data = groupForChart(deals, (deal) => canonicalDealStage(deal.stage, deal.status), {
        secondaryOf: (deal) => Math.round(deal.value),
      });
      return {
        chart,
        type: "bar",
        title: "Open pipeline by stage",
        valueLabel: "Deals",
        secondaryLabel: "Value (R)",
        data,
        total: deals.length,
        scopeNote,
        link: "/deals",
      };
    }

    if (chart === "leads_by_source" || chart === "leads_by_status") {
      if (!canViewLeads(user.profileKey)) throw new ConvexError("Your role can't view leads.");
      const leads = scopeRecords(user, await ctx.db.query("crm_leads").take(SCAN_LIMIT)).filter(
        (lead) => !isRecordArchived(lead),
      );
      const bySource = chart === "leads_by_source";
      return {
        chart,
        type: "bar",
        title: bySource ? "Active leads by source" : "Active leads by status",
        valueLabel: "Leads",
        data: groupForChart(leads, (lead) => (bySource ? lead.source : (lead.leadStatus ?? lead.status))),
        total: leads.length,
        scopeNote,
        link: "/leads",
      };
    }

    if (!canAccessOrganizationManagementModule(user.profileKey, "tasks", "view")) {
      throw new ConvexError("Your role can't view tasks.");
    }
    const tasks = scopeRecords(user, await ctx.db.query("crm_tasks").take(SCAN_LIMIT)).filter(
      (task) => !isRecordArchived(task),
    );
    if (chart === "tasks_by_status") {
      return {
        chart,
        type: "bar",
        title: "Tasks by status",
        valueLabel: "Tasks",
        data: groupForChart(tasks, (task) => task.status),
        total: tasks.length,
        scopeNote,
        link: "/tasks",
      };
    }
    const workspace = await ctx.db.query("workspace_settings").first();
    const { localDate } = describeNow(new Date(), workspace?.timeZone ?? defaultWorkspaceSettings.timeZone);
    const open = tasks.filter((task) => task.status !== "Done" && task.dueDate);
    const data = dueDateBuckets(
      open.map((task) => task.dueDate),
      localDate,
    );
    return {
      chart,
      type: "bar",
      title: "Open tasks due in the next 7 days",
      valueLabel: "Tasks",
      data,
      total: data.reduce((sum, point) => sum + point.value, 0),
      scopeNote,
      link: "/tasks",
    };
  },
});
