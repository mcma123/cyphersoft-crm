// Automations: every call to Zernio. Comment replies use Zernio comment automations; DM auto-replies
// and lead capture use Zernio workflows. Objects are created inactive and only switched on when an
// admin or sales manager activates them. Lead-capture workflows post the answers back to
// /zernio-automation-webhook (http.ts) with a per-automation token and secret header.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import {
  TEMPLATE_PLATFORMS,
  buildCommentAutomation,
  buildCustomWorkflowGraph,
  buildWorkflowGraph,
  stepsCreateLeads,
  validateAutomation,
  type AutomationTemplate,
} from "./automations.lib";
import { automationConfigValidator, automationTemplateValidator } from "./automationValidators";
import { ensureProfileId } from "./socialActions";
import { zernioV1, zernioV2 } from "./zernioV2";

type AutomationActor = { _id: Id<"users">; fullName: string; canApprove: boolean };

async function requireActor(ctx: ActionCtx): Promise<AutomationActor> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("You must be signed in.");
  return await requireActorById(ctx, userId);
}

/** The given server-derived user (signed-in user, or the AI assistant's caller), if active. */
async function requireActorById(ctx: ActionCtx, userId: Id<"users">): Promise<AutomationActor> {
  const actor = await ctx.runQuery(internal.automations.getActor, { userId });
  if (!actor) throw new ConvexError("Your account is not active.");
  return actor;
}

async function loadEditable(
  ctx: ActionCtx,
  automationId: Id<"crm_automations">,
  actor: { _id: Id<"users">; canApprove: boolean },
) {
  const row = await ctx.runQuery(internal.automations.getForAction, { automationId });
  if (!row) throw new ConvexError("That automation no longer exists.");
  if (row.ownerUserId !== actor._id && !actor.canApprove)
    throw new ConvexError("You can only change your own automations.");
  return row;
}

function randomToken(bytes = 24) {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(values, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function setZernioActive(
  row: Pick<Doc<"crm_automations">, "zernioKind" | "zernioId">,
  active: boolean,
) {
  if (!row.zernioId) return;
  if (row.zernioKind === "workflow") {
    await zernioV1(
      `/workflows/${encodeURIComponent(row.zernioId)}/${active ? "activate" : "pause"}`,
      { method: "POST" },
    );
  } else {
    await zernioV1(`/comment-automations/${encodeURIComponent(row.zernioId)}`, {
      method: "PATCH",
      body: { isActive: active },
    });
  }
}

async function deleteZernioObject(row: Pick<Doc<"crm_automations">, "zernioKind" | "zernioId">) {
  if (!row.zernioId) return;
  try {
    await zernioV1(
      `/${row.zernioKind === "workflow" ? "workflows" : "comment-automations"}/${encodeURIComponent(row.zernioId)}`,
      {
        method: "DELETE",
      },
    );
  } catch (error) {
    console.warn("Could not delete the Zernio automation", { error: String(error) });
  }
}

const AUTOMATION_PLATFORMS = new Set(Object.values(TEMPLATE_PLATFORMS).flat());

/** Zernio accounts automations can run on (social accounts and the WhatsApp number). */
type AutomationAccount = { zernioAccountId: string; platform: string; label: string };

export const listAutomationAccounts = action({
  args: {},
  handler: async (ctx): Promise<AutomationAccount[]> => {
    await requireActor(ctx);
    return await automationAccounts(ctx);
  },
});

export const listAutomationAccountsForUser = internalAction({
  args: { userId: v.id("users") },
  handler: async (ctx, args): Promise<AutomationAccount[]> => {
    await requireActorById(ctx, args.userId);
    return await automationAccounts(ctx);
  },
});

/** Connected accounts (live from Zernio) that automations can run on. */
async function automationAccounts(ctx: ActionCtx): Promise<AutomationAccount[]> {
  const profileId = await ensureProfileId(ctx);
  const result = await zernioV2<{ data?: Array<Record<string, unknown>> }>("/accounts", {
    query: { profileId, limit: 100, status: "connected" },
  });
  return (result.data ?? [])
    .filter(
      (account) =>
        typeof account.id === "string" && AUTOMATION_PLATFORMS.has(String(account.platform)),
    )
    .map((account) => ({
      zernioAccountId: String(account.id),
      platform: String(account.platform),
      label: String(account.displayName || account.username || account.platform),
    }));
}

export const saveAutomationArgs = {
  automationId: v.optional(v.id("crm_automations")),
  name: v.string(),
  template: automationTemplateValidator,
  platform: v.string(),
  zernioAccountId: v.string(),
  accountLabel: v.string(),
  config: automationConfigValidator,
};
const saveAutomationValidator = v.object(saveAutomationArgs);

export const saveAutomation = action({
  args: saveAutomationArgs,
  handler: async (ctx, args): Promise<Id<"crm_automations">> => saveAutomationCore(ctx, await requireActor(ctx), args),
});

async function saveAutomationCore(
  ctx: ActionCtx,
  actor: AutomationActor,
  args: Infer<typeof saveAutomationValidator>,
): Promise<Id<"crm_automations">> {
  const problems = validateAutomation(args);
  if (problems.length) throw new ConvexError(problems.join(" "));
  const existing = args.automationId ? await loadEditable(ctx, args.automationId, actor) : null;
  const profileId = await ensureProfileId(ctx);
  const template: AutomationTemplate = args.template;
  const zernioKind = template === "comment_reply" ? ("comment" as const) : ("workflow" as const);
  const name = args.name.trim().slice(0, 120);
  const wasActive = existing?.status === "active";

  // A different kind or account can't be edited in place: replace the Zernio object.
  let zernioId = existing?.zernioId;
  if (
    existing &&
    (existing.zernioKind !== zernioKind || existing.zernioAccountId !== args.zernioAccountId)
  ) {
    await deleteZernioObject(existing);
    zernioId = undefined;
  } else if (existing && wasActive) {
    // Zernio only lets a paused automation change.
    await setZernioActive(existing, false);
  }

  let routeToken = existing?.routeToken;
  let captureSecret = existing?.captureSecret;
  const createsLeads =
    template === "lead_capture" ||
    (template === "custom_workflow" && stepsCreateLeads(args.config.steps));
  if (createsLeads && (!routeToken || !captureSecret)) {
    routeToken = randomToken();
    captureSecret = randomToken();
  }

  if (zernioKind === "comment") {
    const body = buildCommentAutomation({
      name,
      platform: args.platform,
      zernioAccountId: args.zernioAccountId,
      profileId,
      config: args.config,
      isActive: false,
    });
    if (zernioId) {
      await zernioV1(`/comment-automations/${encodeURIComponent(zernioId)}`, {
        method: "PATCH",
        body,
      });
    } else {
      const created = await zernioV1<{ automation?: { id?: string } }>("/comment-automations", {
        method: "POST",
        body,
      });
      zernioId = created.automation?.id;
    }
  } else {
    const siteUrl = process.env.CONVEX_SITE_URL;
    if (createsLeads && !siteUrl) throw new ConvexError("The CRM's public URL is not available.");
    const capture = createsLeads
      ? {
          url: `${siteUrl}/zernio-automation-webhook?a=${routeToken}`,
          secret: captureSecret as string,
        }
      : undefined;
    const graph =
      template === "custom_workflow"
        ? buildCustomWorkflowGraph(args.config, capture)
        : buildWorkflowGraph(template as "dm_auto_reply" | "lead_capture", args.config, capture);
    if (zernioId) {
      await zernioV1(`/workflows/${encodeURIComponent(zernioId)}`, {
        method: "PATCH",
        body: { name, ...graph },
      });
    } else {
      const created = await zernioV1<{ workflow?: { id?: string } }>("/workflows", {
        method: "POST",
        body: {
          profileId,
          accountId: args.zernioAccountId,
          platform: args.platform,
          name,
          description: "Built in Cyphersoft CRM",
          ...graph,
        },
      });
      zernioId = created.workflow?.id;
    }
  }
  if (!zernioId) throw new ConvexError("Zernio didn't return the automation.");

  // An approver's edit of a live automation stays live; anyone else's goes back to draft.
  const keepActive = wasActive && actor.canApprove;
  if (keepActive) await setZernioActive({ zernioKind, zernioId }, true);
  return await ctx.runMutation(internal.automations.saveRecord, {
    automationId: existing?._id,
    ownerUserId: existing?.ownerUserId ?? actor._id,
    ownerName: existing?.ownerName ?? actor.fullName,
    name,
    template,
    platform: args.platform,
    zernioAccountId: args.zernioAccountId,
    accountLabel: args.accountLabel.slice(0, 120),
    config: args.config,
    status: keepActive ? "active" : "draft",
    zernioKind,
    zernioId,
    routeToken,
    captureSecret,
    approvedByName: keepActive ? actor.fullName : undefined,
  });
}

export const activateAutomation = action({
  args: { automationId: v.id("crm_automations") },
  handler: async (ctx, args): Promise<null> => activateAutomationCore(ctx, await requireActor(ctx), args.automationId),
});

async function activateAutomationCore(
  ctx: ActionCtx,
  actor: AutomationActor,
  automationId: Id<"crm_automations">,
): Promise<null> {
  if (!actor.canApprove)
    throw new ConvexError("Only admins and sales managers can switch automations on.");
  const row = await loadEditable(ctx, automationId, actor);
  try {
    await setZernioActive(row, true);
  } catch (error) {
    const message =
      error instanceof ConvexError ? String(error.data) : "Zernio couldn't switch it on.";
    await ctx.runMutation(internal.automations.setError, { automationId: row._id, message });
    throw error instanceof ConvexError ? error : new ConvexError(message);
  }
  await ctx.runMutation(internal.automations.setStatus, {
    automationId: row._id,
    status: "active",
    approvedByName: actor.fullName,
    approvedByUserId: actor._id,
  });
  return null;
}

export const pauseAutomation = action({
  args: { automationId: v.id("crm_automations") },
  handler: async (ctx, args): Promise<null> => pauseAutomationCore(ctx, await requireActor(ctx), args.automationId),
});

async function pauseAutomationCore(
  ctx: ActionCtx,
  actor: AutomationActor,
  automationId: Id<"crm_automations">,
): Promise<null> {
  const row = await loadEditable(ctx, automationId, actor);
  await setZernioActive(row, false);
  await ctx.runMutation(internal.automations.setStatus, {
    automationId: row._id,
    status: "paused",
  });
  return null;
}

export const deleteAutomation = action({
  args: { automationId: v.id("crm_automations") },
  handler: async (ctx, args): Promise<null> => {
    const actor = await requireActor(ctx);
    const row = await loadEditable(ctx, args.automationId, actor);
    if (row.status === "active" && !actor.canApprove)
      throw new ConvexError("Pause it before deleting it.");
    await deleteZernioObject(row);
    await ctx.runMutation(internal.automations.deleteRecord, { automationId: row._id });
    return null;
  },
});

type RunRow = { id: string; status: string; at: string; contact: string; detail: string };

/** The latest runs (workflows) or replies (comment automations) Zernio recorded. */
export const listRuns = action({
  args: { automationId: v.id("crm_automations") },
  handler: async (ctx, args): Promise<RunRow[]> => listRunsCore(ctx, await requireActor(ctx), args.automationId),
});

async function listRunsCore(ctx: ActionCtx, actor: AutomationActor, automationId: Id<"crm_automations">): Promise<RunRow[]> {
  const row = await loadEditable(ctx, automationId, actor);
  if (!row.zernioId) return [];
  const path =
    row.zernioKind === "workflow"
      ? `/workflows/${encodeURIComponent(row.zernioId)}/executions`
      : `/comment-automations/${encodeURIComponent(row.zernioId)}/logs`;
  const raw = await zernioV1<Record<string, unknown>>(path, { query: { limit: 25 } });
  const list = (
    Array.isArray(raw.executions)
      ? raw.executions
      : Array.isArray(raw.logs)
        ? raw.logs
        : Array.isArray(raw.data)
          ? raw.data
          : []
  ) as Array<Record<string, unknown>>;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return list.slice(0, 25).map((item, index) => ({
    id: text(item.id) || text(item._id) || String(index),
    status: text(item.status) || text(item.result) || "recorded",
    at: text(item.createdAt) || text(item.timestamp) || text(item.updatedAt),
    contact:
      text(item.platformIdentifier) ||
      text(item.commenterUsername) ||
      text(item.username) ||
      text(item.authorUsername),
    detail:
      text(item.lastError) || text(item.error) || text(item.commentText) || text(item.message),
  }));
}

// ---------------------------------------------------------------------------------------------------
// The same steps for the AI assistant. It passes the server-derived user id (never one from the model
// or the browser); the owner/approver rules above apply unchanged, and the user approved in the chat.

export const saveAutomationForUser = internalAction({
  args: { userId: v.id("users"), ...saveAutomationArgs },
  handler: async (ctx, { userId, ...args }): Promise<Id<"crm_automations">> =>
    saveAutomationCore(ctx, await requireActorById(ctx, userId), args),
});

export const setAutomationLiveForUser = internalAction({
  args: { userId: v.id("users"), automationId: v.id("crm_automations"), live: v.boolean() },
  handler: async (ctx, args): Promise<null> => {
    const actor = await requireActorById(ctx, args.userId);
    return args.live
      ? await activateAutomationCore(ctx, actor, args.automationId)
      : await pauseAutomationCore(ctx, actor, args.automationId);
  },
});

export const listRunsForUser = internalAction({
  args: { userId: v.id("users"), automationId: v.id("crm_automations") },
  handler: async (ctx, args): Promise<RunRow[]> =>
    listRunsCore(ctx, await requireActorById(ctx, args.userId), args.automationId),
});
