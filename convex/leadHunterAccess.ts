// Lead Hunter access helpers shared by the B2B Lead Finder and the Google Maps Scraper.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

/** Every active user may use Lead Hunter (owner decision 2026-12-07). */
export async function requireLeadHunterUser(ctx: QueryCtx | MutationCtx, userId?: Id<"users"> | null) {
  const id = userId ?? (await getAuthUserId(ctx));
  if (!id) throw new ConvexError("You must be signed in.");
  const user = await ctx.db.get(id);
  if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
  return user;
}

/** The person who started a search, or an admin, may cancel it. */
export function canManageSearch(user: Doc<"users">, search: { createdByUserId: Id<"users"> }) {
  return user.profileKey === "admin" || search.createdByUserId === user._id;
}
