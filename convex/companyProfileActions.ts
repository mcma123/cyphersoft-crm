"use node";

// Company Profile helpers for "use node" actions (they cannot read the database directly).
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import type { CompanyProfile } from "./brand.lib";
import type { EmailBrand } from "./emailLayout.lib";
import { brandFromProfile } from "./notificationEmails.lib";

/** The live Company Profile (defaults when nothing is saved). */
export async function loadCompanyProfileForAction(ctx: ActionCtx): Promise<CompanyProfile> {
  return await ctx.runQuery(internal.companyProfile.getForActions, {});
}

/** Brand and sender name for the automated email layout (emailLayout.lib.ts). */
export async function loadEmailBrand(ctx: ActionCtx): Promise<{ brand: EmailBrand; senderName: string }> {
  const profile = await loadCompanyProfileForAction(ctx);
  return { brand: brandFromProfile(profile), senderName: profile.systemSenderName || "Cyphersoft CRM" };
}

/** Display name for automated CRM email (reminders, alerts, notices) and the Zernio webhook. */
export async function loadSystemSenderName(ctx: ActionCtx) {
  return (await loadCompanyProfileForAction(ctx)).systemSenderName;
}

/**
 * The company logo as a data URI for PDFs rendered inside actions (jsPDF needs the image bytes),
 * or null when there is none (or its file is gone).
 */
export async function loadCompanyLogoDataUri(ctx: ActionCtx, profile: Pick<CompanyProfile, "logoStorageId">) {
  if (!profile.logoStorageId) return null;
  const blob = await ctx.storage.get(profile.logoStorageId as Id<"_storage">);
  if (!blob) return null;
  const contentType = blob.type || "image/png";
  return `data:${contentType};base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;
}
