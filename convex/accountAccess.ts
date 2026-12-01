import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";

export function canViewAccounts(profileKey: string) {
  return [
    "sales_only",
    "sales_plus_development",
    "sales_manager",
    "admin",
    "product_stock_manager",
  ].includes(profileKey);
}

export function canWriteAccounts(profileKey: string) {
  return ["sales_only", "sales_plus_development", "sales_manager", "admin"].includes(profileKey);
}

export function canDeleteAccounts(profileKey: string) {
  return profileKey === "admin";
}

export async function requireAccountViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }

  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  if (!canViewAccounts(user.profileKey)) {
    throw new ConvexError("You do not have access to Accounts.");
  }

  return user;
}

export async function requireAccountEditor(ctx: MutationCtx) {
  const user = await requireAccountViewer(ctx);
  if (!canWriteAccounts(user.profileKey)) {
    throw new ConvexError("You do not have permission to change accounts.");
  }

  return user;
}

export async function requireAccountDeleter(ctx: MutationCtx) {
  const user = await requireAccountViewer(ctx);
  if (!canDeleteAccounts(user.profileKey)) {
    throw new ConvexError("You do not have permission to delete accounts.");
  }

  return user;
}
