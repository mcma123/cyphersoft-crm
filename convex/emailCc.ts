import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, query, type QueryCtx } from "./_generated/server";

// CC on one-to-one emails (Lead, Deal, Contact, Organization "Create an Email" and Quote/Invoice emails):
// the sender may copy any active team member. A member's CC address is their CRM sender address
// (Emails > Settings), else their login email. Members with neither cannot be chosen.

export const MAX_CC_RECIPIENTS = 10;

async function ccAddresses(ctx: QueryCtx, users: Doc<"users">[]) {
  const result = new Map<string, string>();
  for (const user of users) {
    const settings = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (index) => index.eq("userId", user._id))
      .unique();
    const email = (settings?.emailAddress || user.email || "").trim().toLowerCase();
    if (email.includes("@")) result.set(String(user._id), email);
  }
  return result;
}

/** Team members the viewer can CC: every other active user with an email address, A–Z. */
export const listCcTeamMembers = query({
  args: {},
  handler: async (ctx) => {
    const viewerId = await getAuthUserId(ctx);
    if (!viewerId) throw new ConvexError("Not authenticated.");
    const viewer = await ctx.db.get(viewerId);
    if (!viewer || viewer.status !== "active") throw new ConvexError("This account is not active.");
    const users = (
      await ctx.db
        .query("users")
        .withIndex("by_status", (index) => index.eq("status", "active"))
        .collect()
    ).filter((user) => user._id !== viewerId && !user.isAnonymous);
    const addresses = await ccAddresses(ctx, users);
    return users
      .filter((user) => addresses.has(String(user._id)))
      .map((user) => ({
        id: user._id,
        name: user.fullName,
        email: addresses.get(String(user._id))!,
        profileKey: user.profileKey,
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  },
});

/**
 * The CC addresses for a send. Rejects inactive or unknown users and members without an address;
 * drops the sender and duplicates; at most MAX_CC_RECIPIENTS.
 */
export const resolveCcEmails = internalQuery({
  args: { actorUserId: v.id("users"), userIds: v.array(v.id("users")) },
  handler: async (ctx, args): Promise<string[]> => {
    const ids = Array.from(new Set(args.userIds.map(String)))
      .filter((id) => id !== String(args.actorUserId)) as Id<"users">[];
    if (!ids.length) return [];
    if (ids.length > MAX_CC_RECIPIENTS) {
      throw new ConvexError(`CC at most ${MAX_CC_RECIPIENTS} team members.`);
    }
    const users: Doc<"users">[] = [];
    for (const id of ids) {
      const user = await ctx.db.get(id);
      if (!user || user.status !== "active") throw new ConvexError("A CC'd team member is no longer active.");
      users.push(user);
    }
    const addresses = await ccAddresses(ctx, users);
    const emails: string[] = [];
    for (const user of users) {
      const email = addresses.get(String(user._id));
      if (!email) throw new ConvexError(`${user.fullName} has no email address to CC.`);
      if (!emails.includes(email)) emails.push(email);
    }
    return emails;
  },
});
