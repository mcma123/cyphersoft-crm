import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

export function canViewForecast(profileKey: string) {
  return [
    "sales_only",
    "sales_plus_development",
    "sales_manager",
    "admin",
    "product_stock_manager",
  ].includes(profileKey);
}

export function canEditForecast(profileKey: string) {
  return ["sales_only", "sales_plus_development", "sales_manager", "admin"].includes(profileKey);
}

export async function requireForecastViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  if (!canViewForecast(user.profileKey)) {
    throw new ConvexError("You do not have access to Forecast.");
  }
  return user;
}

export async function requireForecastEditor(ctx: MutationCtx) {
  const user = await requireForecastViewer(ctx);
  if (!canEditForecast(user.profileKey)) {
    throw new ConvexError("You do not have permission to change Forecast opportunities.");
  }
  return user;
}

export async function requireForecastDeleter(ctx: MutationCtx) {
  const user = await requireForecastEditor(ctx);
  if (user.profileKey !== "admin") {
    throw new ConvexError("Only administrators can remove Forecast opportunities.");
  }
  return user;
}

export async function requireForecastEditorByUserId(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
) {
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  if (!canViewForecast(user.profileKey)) {
    throw new ConvexError("You do not have access to Forecast.");
  }
  if (!canEditForecast(user.profileKey)) {
    throw new ConvexError("You do not have permission to change Forecast opportunities.");
  }
  return user;
}

export async function requireForecastAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await requireForecastViewer(ctx);
  if (user.profileKey !== "admin") {
    throw new ConvexError("Only administrators can manage Forecast email templates.");
  }
  return user;
}
