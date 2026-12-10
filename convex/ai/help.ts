// Server side of the assistant's guidance tools: which help articles and on-screen targets a user may
// see, computed from the same permission rules as the CRM screens.

import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { canViewDeals } from "../dealAccess.lib";
import { canViewLeads } from "../leadAccess.lib";
import { canAssignLeads } from "../leadOwnership.lib";
import { canAccessOrganizationManagementModule } from "../organizationManagementPolicy.lib";
import { canViewQuotes } from "../quoteAccess.lib";
import { findHelpArticles, resolveHelpTarget, type HelpAccess } from "./helpArticles.lib";
import { assistantCapabilities } from "./toolPolicy.lib";
import { requireAssistantTool } from "./toolAccess";

export function helpAccessFor(profileKey: string): HelpAccess {
  const leadsView = canViewLeads(profileKey);
  const capabilities = assistantCapabilities(profileKey);
  return {
    any: true,
    leads_view: leadsView,
    leads_create: leadsView && canAssignLeads(profileKey),
    leads_edit: leadsView && canAssignLeads(profileKey),
    tasks_view: canAccessOrganizationManagementModule(profileKey, "tasks", "view"),
    tasks_create: canAccessOrganizationManagementModule(profileKey, "tasks", "create"),
    calendar_edit: canAccessOrganizationManagementModule(profileKey, "calendar", "edit"),
    quotes_view: canViewQuotes(profileKey),
    deals_view: canViewDeals(profileKey),
    demos_edit: canAccessOrganizationManagementModule(profileKey, "demos", "edit"),
    // Same rules as the assistant's tools for these modules (toolPolicy.lib.ts).
    lead_hunter: capabilities.leadHunter,
    conversations: capabilities.conversations,
    social: capabilities.social,
    automations: capabilities.automations,
    messages: capabilities.messages,
    admin: profileKey === "admin",
  };
}

export const findArticles = internalQuery({
  args: { userId: v.id("users"), question: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, "get_help_article");
    const access = helpAccessFor(user.profileKey);
    const articles = findHelpArticles(args.question.slice(0, 300), access);
    return {
      articles: articles.map((article) => {
        const target = article.target ? resolveHelpTarget(article.target, access) : null;
        return {
          title: article.title,
          steps: article.steps,
          tip: article.tip ?? null,
          // The chat shows a "Take me there" button for this automatically.
          showMe: target ? { route: target.route, target: target.id, label: target.label } : null,
        };
      }),
      note: articles.length
        ? undefined
        : "No help article matches. Answer from general CRM knowledge only if you are confident, otherwise say you don't know.",
    };
  },
});

export const resolveTarget = internalQuery({
  args: { userId: v.id("users"), target: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, "show_me");
    const target = resolveHelpTarget(args.target, helpAccessFor(user.profileKey));
    if (!target) return { found: false as const };
    return { found: true as const, route: target.route, target: target.id, label: target.label };
  },
});
