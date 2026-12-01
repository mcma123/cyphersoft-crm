// Company Profile: the identity each deployment prints on quotes, invoices, delivery notes and
// statements and uses for email (sender domain, system sender name, sign-off). Stored on the single
// `workspace_settings` row and merged over DEFAULT_COMPANY_PROFILE (companyProfile.lib.ts), so a
// fresh deployment falls back to the defaults. Admins edit it in Settings > Company profile.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import {
  defaultWorkspaceSettings,
  normalizeCompanyName,
  normalizeCurrency,
  normalizeTimeZone,
  normalizeWebsite,
  requireAdminViewer,
} from "./adminSettings";
import type { CompanyProfile } from "./brand.lib";
import { isBareHostname, isValidEmailAddress, mergeCompanyProfile } from "./companyProfile.lib";

/** Logo formats jsPDF can embed in the document PDFs. */
const LOGO_CONTENT_TYPES = ["image/png", "image/jpeg"];
const LOGO_MAX_BYTES = 1024 * 1024;
const LOGO_UPLOAD_MAX_AGE_MS = 60 * 60 * 1000;
const MAX_ADDRESS_LINES = 6;

async function loadWorkspaceRow(ctx: QueryCtx | MutationCtx) {
  return (await ctx.db.query("workspace_settings").take(1))[0] ?? null;
}

/** The live company identity for queries and mutations (defaults when nothing is saved). */
export async function loadCompanyProfile(ctx: QueryCtx | MutationCtx): Promise<CompanyProfile> {
  return mergeCompanyProfile(await loadWorkspaceRow(ctx));
}

/** The uploaded logo's URL, or null when there is no logo (or its file is gone). */
export async function companyLogoUrl(ctx: QueryCtx | MutationCtx, profile: CompanyProfile) {
  return profile.logoStorageId ? await ctx.storage.getUrl(profile.logoStorageId as Id<"_storage">) : null;
}

/** For actions: `ctx.runQuery(internal.companyProfile.getForActions, {})`. */
export const getForActions = internalQuery({
  args: {},
  handler: async (ctx): Promise<CompanyProfile> => loadCompanyProfile(ctx),
});

/** Document branding for any signed-in user (document previews and PDF downloads). */
export const getDocumentBranding = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const profile = await loadCompanyProfile(ctx);
    return { companyName: profile.companyName, logoUrl: await companyLogoUrl(ctx, profile) };
  },
});

function mapProfileSettings(row: Doc<"workspace_settings"> | null, profile: CompanyProfile, logoUrl: string | null) {
  return {
    companyName: row?.companyName ?? profile.companyName,
    legalName: row?.legalName ?? "",
    website: row?.website ?? profile.website,
    email: row ? (row.email ?? "") : profile.email,
    phone: row?.phone ?? "",
    addressLines: row?.addressLines ?? [...profile.addressLines],
    vatNumber: row?.vatNumber ?? "",
    registrationNumber: row?.registrationNumber ?? "",
    bankAccountName: row ? (row.bankAccountName ?? "") : profile.banking.accountName,
    bankName: row?.bankName ?? "",
    bankBranch: row?.bankBranch ?? "",
    bankAccountNumber: row?.bankAccountNumber ?? "",
    paymentTerms: row ? (row.paymentTerms ?? "") : profile.banking.terms,
    emailSenderDomain: row?.emailSenderDomain ?? "",
    systemSenderName: row?.systemSenderName ?? "",
    emailSignOff: row?.emailSignOff ?? "",
    currency: row?.currency ?? defaultWorkspaceSettings.currency,
    timeZone: row?.timeZone ?? defaultWorkspaceSettings.timeZone,
    logoUrl,
    // What blank email-identity fields fall back to (shown as placeholders).
    defaults: {
      emailSenderDomain: mergeCompanyProfile(null).emailSenderDomain,
      systemSenderName: mergeCompanyProfile(null).systemSenderName,
      emailSignOff: profile.companyName,
    },
    updatedAt: row?.updatedAt ?? "",
  };
}

export const getCompanyProfileSettings = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const row = await loadWorkspaceRow(ctx);
    const profile = mergeCompanyProfile(row);
    return mapProfileSettings(row, profile, await companyLogoUrl(ctx, profile));
  },
});

function limited(value: string, label: string, max: number) {
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ConvexError(`${label} must be ${max} characters or fewer.`);
  return trimmed;
}

function normalizeSenderDomain(value: string) {
  const domain = value.trim().toLowerCase().replace(/^@/, "");
  if (domain && !isBareHostname(domain)) {
    throw new ConvexError("Email sender domain must be a bare domain such as example.co.za (no https:// or @).");
  }
  return domain;
}

function normalizeOptionalEmail(value: string) {
  const email = limited(value, "Email", 254).toLowerCase();
  if (email && !isValidEmailAddress(email)) throw new ConvexError("Enter a valid company email address.");
  return email;
}

function normalizeSystemSenderName(value: string) {
  const name = limited(value, "System sender name", 80);
  if (/[<>"\r\n]/.test(name)) throw new ConvexError("System sender name cannot contain <, > or quotes.");
  return name;
}

function normalizeAddressLines(lines: string[]) {
  const normalized = lines.map((line) => limited(line, "Each address line", 120)).filter(Boolean);
  if (normalized.length > MAX_ADDRESS_LINES) {
    throw new ConvexError(`Use at most ${MAX_ADDRESS_LINES} address lines.`);
  }
  return normalized;
}

export const updateCompanyProfile = mutation({
  args: {
    companyName: v.string(),
    legalName: v.string(),
    website: v.string(),
    email: v.string(),
    phone: v.string(),
    addressLines: v.array(v.string()),
    vatNumber: v.string(),
    registrationNumber: v.string(),
    bankAccountName: v.string(),
    bankName: v.string(),
    bankBranch: v.string(),
    bankAccountNumber: v.string(),
    paymentTerms: v.string(),
    emailSenderDomain: v.string(),
    systemSenderName: v.string(),
    emailSignOff: v.string(),
    currency: v.string(),
    timeZone: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdminViewer(ctx);
    const normalized = {
      companyName: normalizeCompanyName(args.companyName),
      legalName: limited(args.legalName, "Legal name", 160),
      website: normalizeWebsite(args.website),
      email: normalizeOptionalEmail(args.email),
      phone: limited(args.phone, "Phone", 40),
      addressLines: normalizeAddressLines(args.addressLines),
      vatNumber: limited(args.vatNumber, "VAT number", 40),
      registrationNumber: limited(args.registrationNumber, "Registration number", 40),
      bankAccountName: limited(args.bankAccountName, "Account name", 120),
      bankName: limited(args.bankName, "Bank", 120),
      bankBranch: limited(args.bankBranch, "Branch", 120),
      bankAccountNumber: limited(args.bankAccountNumber, "Account number", 60),
      paymentTerms: limited(args.paymentTerms, "Payment terms", 120),
      emailSenderDomain: normalizeSenderDomain(args.emailSenderDomain),
      systemSenderName: normalizeSystemSenderName(args.systemSenderName),
      emailSignOff: limited(args.emailSignOff, "Email sign-off", 200),
      currency: normalizeCurrency(args.currency),
      timeZone: normalizeTimeZone(args.timeZone),
    };
    const now = new Date().toISOString();
    const existing = await loadWorkspaceRow(ctx);
    const previous = mergeCompanyProfile(existing);
    let id: Id<"workspace_settings">;
    if (existing) {
      id = existing._id;
      await ctx.db.patch(existing._id, { ...normalized, updatedAt: now, updatedByUserId: actor._id });
    } else {
      id = await ctx.db.insert("workspace_settings", { ...normalized, updatedAt: now, updatedByUserId: actor._id });
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "settings.workspace_updated",
      aggregateType: "settings",
      aggregateId: id,
      detail: `${actor.fullName} updated the company profile.`,
      data: normalized,
      metadata: {
        previousProfile: {
          companyName: previous.companyName,
          website: previous.website,
          emailSenderDomain: previous.emailSenderDomain,
          systemSenderName: previous.systemSenderName,
        },
      },
    });

    const row = await ctx.db.get(id);
    const profile = mergeCompanyProfile(row);
    return mapProfileSettings(row, profile, await companyLogoUrl(ctx, profile));
  },
});

export const generateLogoUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    return ctx.storage.generateUploadUrl();
  },
});

async function deleteStoredFile(ctx: MutationCtx, storageId: Id<"_storage">) {
  // A file that is already gone must not block replacing or removing the logo.
  if (await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
}

export const setCompanyLogo = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const actor = await requireAdminViewer(ctx);
    const file = await ctx.db.system.get(args.storageId);
    if (!file) throw new ConvexError("The uploaded logo could not be found. Try again.");
    const contentType = (file.contentType ?? "").toLowerCase();
    const existing = await loadWorkspaceRow(ctx);
    if (existing?.logoStorageId === args.storageId) return { logoUrl: await ctx.storage.getUrl(args.storageId) };
    // Only a fresh upload may become the logo: replacing/removing the logo deletes its file, so a
    // file owned by an email attachment or signature must never be claimed.
    const [attachmentOwner, signatureOwner] = await Promise.all([
      ctx.db
        .query("crm_email_attachments")
        .filter((q) => q.eq(q.field("storageId"), args.storageId))
        .first(),
      ctx.db
        .query("user_email_signatures")
        .filter((q) => q.eq(q.field("storageId"), args.storageId))
        .first(),
    ]);
    if (attachmentOwner || signatureOwner || Date.now() - file._creationTime > LOGO_UPLOAD_MAX_AGE_MS) {
      throw new ConvexError("Upload the logo again before saving.");
    }
    const error = !LOGO_CONTENT_TYPES.includes(contentType)
      ? "The logo must be a PNG or JPEG image."
      : file.size > LOGO_MAX_BYTES
        ? "The logo must be 1 MB or smaller."
        : null;
    if (error) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError(error);
    }

    const now = new Date().toISOString();
    let id: Id<"workspace_settings">;
    if (existing) {
      id = existing._id;
      if (existing.logoStorageId) await deleteStoredFile(ctx, existing.logoStorageId);
      await ctx.db.patch(existing._id, { logoStorageId: args.storageId, updatedAt: now, updatedByUserId: actor._id });
    } else {
      id = await ctx.db.insert("workspace_settings", {
        companyName: defaultWorkspaceSettings.companyName,
        website: defaultWorkspaceSettings.website,
        currency: defaultWorkspaceSettings.currency,
        timeZone: defaultWorkspaceSettings.timeZone,
        logoStorageId: args.storageId,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "settings.workspace_updated",
      aggregateType: "settings",
      aggregateId: id,
      detail: `${actor.fullName} ${existing?.logoStorageId ? "replaced" : "added"} the company logo.`,
      data: { action: existing?.logoStorageId ? "logo_replaced" : "logo_added", contentType, size: file.size },
      metadata: null,
    });
    return { logoUrl: await ctx.storage.getUrl(args.storageId) };
  },
});

export const removeCompanyLogo = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdminViewer(ctx);
    const existing = await loadWorkspaceRow(ctx);
    if (!existing?.logoStorageId) return { removed: false };
    await deleteStoredFile(ctx, existing.logoStorageId);
    const now = new Date().toISOString();
    await ctx.db.patch(existing._id, { logoStorageId: undefined, updatedAt: now, updatedByUserId: actor._id });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "settings.workspace_updated",
      aggregateType: "settings",
      aggregateId: existing._id,
      detail: `${actor.fullName} removed the company logo.`,
      data: { action: "logo_removed" },
      metadata: null,
    });
    return { removed: true };
  },
});
