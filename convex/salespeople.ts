import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

// Salesperson filter for the Reports and Forecast dashboards (Admins and Sales Managers only):
// the active users whose work can be shown, and the chosen one.

const NON_SALES_PROFILES = new Set(["product_stock_manager"]);

export async function listSalespeople(ctx: QueryCtx) {
  return (await ctx.db.query("users").collect())
    .filter((user) => user.status === "active" && !NON_SALES_PROFILES.has(user.profileKey))
    .map((user) => ({ id: user._id, name: user.fullName }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

/** The chosen salesperson when the viewer may see everyone's work; otherwise null (no filter). */
export async function chosenSalesperson(
  ctx: QueryCtx,
  canSeeAll: boolean,
  salespersonUserId: Id<"users"> | undefined,
): Promise<Doc<"users"> | null> {
  if (!canSeeAll || !salespersonUserId) return null;
  return (await ctx.db.get(salespersonUserId)) ?? null;
}
