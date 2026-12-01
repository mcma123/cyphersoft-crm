import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import { internalAction, internalMutation } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { matchesOwnerVariant } from "./ownerMatching.lib";

// One-time, idempotent consolidation of a user's owner-name variants onto their account.
// Run: npx convex run ownerConsolidation:run '{"userId":"…","displayName":"…","emailDisplayName":"…","variants":[…],"dryRun":true}'

type OwnerFields = { name: string[]; id?: string };

const OWNER_TABLES: Record<string, OwnerFields> = {
  crm_leads: { name: ["ownerName", "leadOwner"], id: "ownerUserId" },
  crm_tasks: { name: ["ownerName"], id: "ownerUserId" },
  crm_organizations: { name: ["ownerName"], id: "ownerUserId" },
  crm_contacts: { name: ["ownerName"], id: "ownerUserId" },
  crm_calendar_events: { name: ["ownerName"], id: "ownerUserId" },
  crm_demos: { name: ["salespersonName"], id: "salespersonUserId" },
  crm_deals: { name: ["ownerName"] },
  crm_accounts: { name: ["ownerName"] },
  crm_quotes: { name: ["ownerName"] },
  crm_invoices: { name: ["ownerName"] },
  crm_delivery_notes: { name: ["ownerName"] },
};

const consolidationArgs = {
  userId: v.id("users"),
  displayName: v.string(),
  variants: v.array(v.string()),
  dryRun: v.boolean(),
};

export const consolidateOwnerTable = internalMutation({
  args: { ...consolidationArgs, table: v.string() },
  handler: async (ctx, args) => {
    const fields = OWNER_TABLES[args.table];
    if (!fields) throw new ConvexError(`Unsupported table ${args.table}.`);
    const user = await ctx.db.get(args.userId);
    if (!user) throw new ConvexError("User not found.");
    const variants = [...args.variants, args.displayName, user.fullName, user.username];
    const rows = (await ctx.db.query(args.table as TableNames).collect()) as Array<
      Record<string, unknown> & { _id: Id<TableNames> }
    >;
    let matched = 0;
    let changed = 0;
    for (const row of rows) {
      const ownedById = fields.id ? row[fields.id] === args.userId : false;
      const ownedByName = fields.name.some((field) => matchesOwnerVariant(row[field] as string, variants));
      if (!ownedById && !ownedByName) continue;
      matched += 1;
      const patch: Record<string, unknown> = {};
      for (const field of fields.name) {
        if (row[field] !== args.displayName) patch[field] = args.displayName;
      }
      if (fields.id && row[fields.id] !== args.userId) patch[fields.id] = args.userId;
      if (!Object.keys(patch).length) continue;
      changed += 1;
      if (!args.dryRun) await ctx.db.patch(row._id, patch as never);
    }
    if (!args.dryRun && changed) {
      await appendAdminAuditEvent(ctx, {
        occurredAt: new Date().toISOString(),
        actorUserId: null,
        actorDisplayName: "System",
        eventType: "user.owner_records_consolidated",
        aggregateType: "user",
        aggregateId: args.userId,
        detail: `Consolidated ${changed} ${args.table} owner record(s) onto ${args.displayName}.`,
        data: { table: args.table, matched, changed, variants: args.variants },
        metadata: { source: "owner-consolidation" },
      });
    }
    return { table: args.table, matched, changed };
  },
});

export const renameConsolidatedUser = internalMutation({
  args: {
    userId: v.id("users"),
    displayName: v.string(),
    emailDisplayName: v.string(),
    dryRun: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) throw new ConvexError("User not found.");
    const initials = args.displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("");
    const patch = {
      fullName: args.displayName,
      name: args.displayName,
      initials,
      emailDisplayName: args.emailDisplayName,
    };
    const before = {
      fullName: user.fullName,
      name: user.name,
      initials: user.initials,
      emailDisplayName: user.emailDisplayName,
      username: user.username,
    };
    const changed = (Object.keys(patch) as Array<keyof typeof patch>).some((key) => user[key] !== patch[key]);
    if (!args.dryRun && changed) {
      const now = new Date().toISOString();
      await ctx.db.patch(user._id, { ...patch, updatedAt: now });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: null,
        actorDisplayName: "System",
        eventType: "user.profile_changed",
        aggregateType: "user",
        aggregateId: user._id,
        detail: `Renamed ${before.fullName} to ${args.displayName} in the CRM; emails keep ${args.emailDisplayName}.`,
        data: { ...patch },
        metadata: { source: "owner-consolidation", previous: before },
      });
    }
    return { before, after: { ...patch, username: user.username }, changed };
  },
});

export const run = internalAction({
  args: { ...consolidationArgs, emailDisplayName: v.string() },
  handler: async (ctx, args): Promise<unknown> => {
    const { emailDisplayName, ...tableArgs } = args;
    // Tables first so the user's current name is still recognised as a variant.
    const tables = [];
    for (const table of Object.keys(OWNER_TABLES)) {
      tables.push(await ctx.runMutation(internal.ownerConsolidation.consolidateOwnerTable, { ...tableArgs, table }));
    }
    const user = await ctx.runMutation(internal.ownerConsolidation.renameConsolidatedUser, {
      userId: args.userId,
      displayName: args.displayName,
      emailDisplayName,
      dryRun: args.dryRun,
    });
    return { dryRun: args.dryRun, user, tables };
  },
});
