import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { isAssignableLeadOwner } from "./leadOwnership.lib";
import { matchOwnerByName, normalizeOwnerName } from "./ownerMatching.lib";

export { matchOwnerByName, normalizeOwnerName };

export function isAssignableOwner(user: { profileKey: string; status: string }) {
  return isAssignableLeadOwner(user);
}

export async function listAssignableOwnerUsers(ctx: QueryCtx | MutationCtx) {
  const users = await ctx.db
    .query("users")
    .withIndex("by_status", (index) => index.eq("status", "active"))
    .collect();
  return users.filter(isAssignableOwner);
}

export const OWNER_NOT_IN_LIST = "Choose an owner from the list of CRM users.";

/**
 * Resolves an owner chosen in a form. A user id wins; a typed name is accepted only when it matches
 * a CRM user exactly or is the record's unchanged legacy owner. Blank falls back to the actor.
 */
export async function resolveOwnerSelection(
  ctx: MutationCtx,
  input: {
    ownerUserId?: Id<"users"> | null;
    ownerName?: string | null;
    actor: Pick<Doc<"users">, "_id" | "fullName">;
    existing?: { ownerUserId?: Id<"users"> | null; ownerName: string } | null;
  },
): Promise<{ ownerUserId: Id<"users"> | undefined; ownerName: string }> {
  if (input.ownerUserId) {
    const user = await ctx.db.get(input.ownerUserId);
    if (!user || !isAssignableOwner(user)) throw new ConvexError(OWNER_NOT_IN_LIST);
    return { ownerUserId: user._id, ownerName: user.fullName };
  }
  const typed = (input.ownerName ?? "").trim();
  if (!typed) {
    if (input.existing) {
      return { ownerUserId: input.existing.ownerUserId ?? undefined, ownerName: input.existing.ownerName };
    }
    return { ownerUserId: input.actor._id, ownerName: input.actor.fullName };
  }
  const match = matchOwnerByName(await listAssignableOwnerUsers(ctx), typed);
  if (match) return { ownerUserId: match._id, ownerName: match.fullName };
  if (input.existing && normalizeOwnerName(input.existing.ownerName) === normalizeOwnerName(typed)) {
    return { ownerUserId: input.existing.ownerUserId ?? undefined, ownerName: input.existing.ownerName };
  }
  throw new ConvexError(OWNER_NOT_IN_LIST);
}

// Imports: canonical user when the file names one, otherwise the importer.
export function resolveImportedOwner<T extends { _id: Id<"users">; fullName: string; username: string; profileKey: string; status: string }>(
  users: T[],
  fileOwner: string | null | undefined,
  importer: Pick<Doc<"users">, "_id" | "fullName">,
) {
  const match = fileOwner ? matchOwnerByName(users, fileOwner) : null;
  return match
    ? { ownerUserId: match._id, ownerName: match.fullName }
    : { ownerUserId: importer._id, ownerName: importer.fullName };
}
