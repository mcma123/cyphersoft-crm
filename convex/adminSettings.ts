import { QUOTE_DOCUMENT_BANKING } from "./quoteDocumentPolicy.lib";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { DEFAULT_COMPANY_PROFILE } from "./brand.lib";

const defaultWorkspaceSettings = {
  id: "workspace_defaults",
  companyName: DEFAULT_COMPANY_PROFILE.companyName,
  website: DEFAULT_COMPANY_PROFILE.website,
  currency: "ZAR",
  timeZone: "Africa/Johannesburg",
  updatedAt: "",
  updatedByUserId: null as string | null,
};

const defaultSecuritySettings = {
  id: "security_defaults",
  requireStrongPasswords: true,
  requireTwoFactorAuth: false,
  autoSignOutMinutes: 30,
  updatedAt: "",
  updatedByUserId: null as string | null,
};

const defaultQuotePaymentSettings = {
  id: "quote_payment_defaults",
  bankName: QUOTE_DOCUMENT_BANKING.bankName,
  branchName: QUOTE_DOCUMENT_BANKING.branchName,
  accountNumber: QUOTE_DOCUMENT_BANKING.accountNumber,
  updatedAt: "",
  updatedByUserId: null as string | null,
};

async function requireAdminViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }
  if (user.profileKey !== "admin" || user.status !== "active") {
    throw new ConvexError("Administrator access is required.");
  }

  return user;
}

function mapWorkspaceSettings(document: {
  _id: string;
  companyName: string;
  website: string;
  currency: string;
  timeZone: string;
  updatedAt: string;
  updatedByUserId?: string;
}) {
  return {
    id: document._id,
    companyName: document.companyName,
    website: document.website,
    currency: document.currency,
    timeZone: document.timeZone,
    updatedAt: document.updatedAt,
    updatedByUserId: document.updatedByUserId ?? null,
  };
}

function mapSecuritySettings(document: {
  _id: string;
  requireStrongPasswords: boolean;
  requireTwoFactorAuth: boolean;
  autoSignOutMinutes: number;
  updatedAt: string;
  updatedByUserId?: string;
}) {
  return {
    id: document._id,
    requireStrongPasswords: document.requireStrongPasswords,
    requireTwoFactorAuth: document.requireTwoFactorAuth,
    autoSignOutMinutes: document.autoSignOutMinutes,
    updatedAt: document.updatedAt,
    updatedByUserId: document.updatedByUserId ?? null,
  };
}

function normalizeCompanyName(value: string) {
  const normalized = value.trim();
  if (normalized.length < 2 || normalized.length > 120) {
    throw new ConvexError("Company name must be between 2 and 120 characters.");
  }
  return normalized;
}

function normalizeWebsite(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new ConvexError("Website is required.");
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new ConvexError("Website must be a valid URL or hostname.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConvexError("Website must use HTTP or HTTPS.");
  }
  if (!parsed.hostname) {
    throw new ConvexError("Website hostname is required.");
  }

  if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
    parsed.pathname = "";
  }

  return parsed.toString();
}

function normalizeCurrency(value: string) {
  const normalized = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new ConvexError("Currency must be a 3-letter ISO code.");
  }
  return normalized;
}

function normalizeTimeZone(value: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError("Time zone is required.");
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: normalized }).format(new Date());
  } catch {
    throw new ConvexError("Time zone must be a valid IANA time zone.");
  }

  return normalized;
}

function normalizeAutoSignOutMinutes(value: number) {
  if (!Number.isInteger(value) || value < 5 || value > 1440) {
    throw new ConvexError("Auto sign-out must be a whole number between 5 and 1440 minutes.");
  }

  return value;
}


export const getWorkspaceSettings = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const documents = await ctx.db.query("workspace_settings").take(1);
    const document = documents[0];
    return document ? mapWorkspaceSettings(document) : defaultWorkspaceSettings;
  },
});

export const updateWorkspaceSettings = mutation({
  args: {
    companyName: v.string(),
    website: v.string(),
    currency: v.string(),
    timeZone: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdminViewer(ctx);
    const normalized = {
      companyName: normalizeCompanyName(args.companyName),
      website: normalizeWebsite(args.website),
      currency: normalizeCurrency(args.currency),
      timeZone: normalizeTimeZone(args.timeZone),
    };
    const now = new Date().toISOString();
    const existing = (await ctx.db.query("workspace_settings").take(1))[0];

    let id;
    let previousSettings = defaultWorkspaceSettings;
    if (existing) {
      previousSettings = mapWorkspaceSettings(existing);
      id = existing._id;
      await ctx.db.patch(existing._id, {
        ...normalized,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    } else {
      id = await ctx.db.insert("workspace_settings", {
        ...normalized,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    }

    const stored = await ctx.db.get(id);
    if (!stored) {
      throw new ConvexError("Failed to load workspace settings after update.");
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "settings.workspace_updated",
      aggregateType: "settings",
      aggregateId: id,
      detail: `${actor.fullName} updated workspace settings.`,
      data: {
        companyName: normalized.companyName,
        website: normalized.website,
        currency: normalized.currency,
        timeZone: normalized.timeZone,
      },
      metadata: {
        previousSettings: {
          companyName: previousSettings.companyName,
          website: previousSettings.website,
          currency: previousSettings.currency,
          timeZone: previousSettings.timeZone,
        },
      },
    });

    return mapWorkspaceSettings(stored);
  },
});

export const getSecuritySettings = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const documents = await ctx.db.query("security_settings").take(1);
    const document = documents[0];
    return document ? mapSecuritySettings(document) : defaultSecuritySettings;
  },
});

export const updateSecuritySettings = mutation({
  args: {
    requireStrongPasswords: v.boolean(),
    requireTwoFactorAuth: v.boolean(),
    autoSignOutMinutes: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdminViewer(ctx);
    const normalized = {
      requireStrongPasswords: args.requireStrongPasswords,
      requireTwoFactorAuth: args.requireTwoFactorAuth,
      autoSignOutMinutes: normalizeAutoSignOutMinutes(args.autoSignOutMinutes),
    };
    const now = new Date().toISOString();
    const existing = (await ctx.db.query("security_settings").take(1))[0];

    let id;
    let previousSettings = defaultSecuritySettings;
    if (existing) {
      previousSettings = mapSecuritySettings(existing);
      id = existing._id;
      await ctx.db.patch(existing._id, {
        ...normalized,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    } else {
      id = await ctx.db.insert("security_settings", {
        ...normalized,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    }

    const stored = await ctx.db.get(id);
    if (!stored) {
      throw new ConvexError("Failed to load security settings after update.");
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "settings.security_updated",
      aggregateType: "settings",
      aggregateId: id,
      detail: `${actor.fullName} updated security settings.`,
      data: {
        requireStrongPasswords: normalized.requireStrongPasswords,
        requireTwoFactorAuth: normalized.requireTwoFactorAuth,
        autoSignOutMinutes: normalized.autoSignOutMinutes,
      },
      metadata: {
        previousSettings: {
          requireStrongPasswords: previousSettings.requireStrongPasswords,
          requireTwoFactorAuth: previousSettings.requireTwoFactorAuth,
          autoSignOutMinutes: previousSettings.autoSignOutMinutes,
        },
      },
    });

    return mapSecuritySettings(stored);
  },
});

export const getQuotePaymentSettings = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    return { ...defaultQuotePaymentSettings, accountName: QUOTE_DOCUMENT_BANKING.accountName, terms: QUOTE_DOCUMENT_BANKING.terms };
  },
});

export const updateQuotePaymentSettings = mutation({
  args: {
    bankName: v.string(),
    branchName: v.string(),
    accountNumber: v.string(),
  },
  handler: async (ctx, args) => {
    await requireAdminViewer(ctx);
    throw new ConvexError("Quote and invoice banking details are fixed and cannot be edited.");
  },
});
