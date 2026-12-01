import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireAccountDeleter, requireAccountEditor, requireAccountViewer } from "./accountAccess";
import {
  ACCOUNT_FILTER_COLUMNS,
  filterAccountsExact,
  searchAccounts,
  isAccountOwnedByActor,
  sanitizeAccountFilters,
  type AccountFilter,
} from "./accountFilters.lib";
import { listUserModuleViews } from "./savedViews";
import {
  accountDuplicateIdentities,
  addIdentityKeys,
  emptyDuplicateReasonCounts,
  findDuplicateReason,
} from "./importDeduplication.lib";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import {
  listAssignableOwnerUsers,
  resolveImportedOwner,
  resolveOwnerSelection,
} from "./ownerSelection.lib";
import { buildMergePatch, normalizeMergeWebsite, sharedMergeSignals } from "./recordMerge.lib";
import {
  archivePatch,
  canActorArchiveRecord,
  isRecordArchived,
  matchesArchiveScope,
  normalizeArchiveScope,
  uniqueArchiveBatch, ownershipRefusalMessage } from "./recordArchive.lib";

const accountMergeFields = [
  "name",
  "contactName",
  "dealsCount",
  "openDeals",
  "touchpoints",
  "lastContactAt",
  "totalValueZar",
  "ownerName",
  "industry",
  "city",
  "website",
  "employeeBand",
  "notes",
] as const;

const mergeChoiceValidator = v.object({ field: v.string(), sourceId: v.id("crm_accounts") });

const accountFilterColumnValidator = v.union(
  ...ACCOUNT_FILTER_COLUMNS.map((column) => v.literal(column)),
);

const accountFilterValidator = v.object({
  column: accountFilterColumnValidator,
  value: v.string(),
});

function validateAccountFilters(filters: readonly AccountFilter[]) {
  if (filters.length > ACCOUNT_FILTER_COLUMNS.length) {
    throw new ConvexError(
      `No more than ${ACCOUNT_FILTER_COLUMNS.length} account filters may be active.`,
    );
  }
  const columns = new Set(filters.map((filter) => filter.column));
  if (columns.size !== filters.length || filters.some((filter) => !filter.value.trim())) {
    throw new ConvexError("Account filters must use unique columns and non-empty values.");
  }
  return filters.map((filter) => ({ ...filter, value: filter.value.trim() }));
}

const seedAccounts = [
  {
    name: "Annadale Organization (Eswatini)",
    contactName: "",
    dealsCount: 1,
    openDeals: 0,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 174904,
    ownerName: "Barry",
  },
  {
    name: "The Almond Tree",
    contactName: "",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 113433,
    ownerName: "Andrew",
  },
  {
    name: "DSJ The German Organization",
    contactName: "",
    dealsCount: 2,
    openDeals: 0,
    touchpoints: 1,
    lastContactAt: "02 Apr",
    totalValueZar: 109210,
    ownerName: "Julie",
  },
  {
    name: "Eikendale Primary Organization",
    contactName: "",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 100900,
    ownerName: "Julie",
  },
  {
    name: "La Salle",
    contactName: "",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 71299,
    ownerName: "Julie",
  },
  {
    name: "Cornerstone College",
    contactName: "",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 66106,
    ownerName: "Ntabiseng",
  },
  {
    name: "New Lesedi College",
    contactName: "",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 60687,
    ownerName: "Barry",
  },
  {
    name: "Hoedspruit Christian Organization",
    contactName: "",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 57706,
    ownerName: "Mike",
  },
  {
    name: "Bradford Organization",
    contactName: "",
    dealsCount: 1,
    openDeals: 1,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 53904,
    ownerName: "Mike",
  },
  {
    name: "Sunshine Independent (LP)",
    contactName: "",
    dealsCount: 1,
    openDeals: 0,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar: 52512,
    ownerName: "Ntabiseng",
  },
];

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function normalizeOptionalText(value: string | undefined) {
  const normalized = value?.trim() ?? "";
  return normalized ? normalized : "";
}

function normalizeNonNegativeNumber(value: number | undefined) {
  if (value === undefined) {
    return 0;
  }

  if (!Number.isFinite(value) || value < 0) {
    throw new ConvexError("Numeric values must be 0 or greater.");
  }

  return value;
}

function mapAccount(document: {
  _id: string;
  name: string;
  contactName: string;
  dealsCount: number;
  openDeals: number;
  touchpoints: number;
  lastContactAt: string;
  totalValueZar: number;
  ownerName: string;
  industry: string;
  city: string;
  website: string;
  employeeBand: string;
  notes: string;
  createdAt?: string;
  updatedAt: string;
  archivedAt?: string;
}) {
  return {
    id: document._id,
    name: document.name,
    contactName: document.contactName,
    dealsCount: document.dealsCount,
    openDeals: document.openDeals,
    touchpoints: document.touchpoints,
    lastContactAt: document.lastContactAt,
    totalValueZar: document.totalValueZar,
    ownerName: document.ownerName,
    industry: document.industry,
    city: document.city,
    website: document.website,
    employeeBand: document.employeeBand,
    notes: document.notes,
    createdAt: document.createdAt ?? null,
    updatedAt: document.updatedAt,
    archivedAt: document.archivedAt ?? null,
  };
}

async function loadAccountBatch(ctx: MutationCtx, accountIds: Doc<"crm_accounts">["_id"][]) {
  const batch = uniqueArchiveBatch(accountIds);
  if (batch.error) throw new ConvexError(batch.error);
  const accounts = await Promise.all(batch.ids.map((accountId) => ctx.db.get(accountId)));
  if (accounts.some((account) => !account)) throw new ConvexError("One or more accounts were not found.");
  return accounts as Doc<"crm_accounts">[];
}

async function removeAccount(ctx: MutationCtx, viewer: Doc<"users">, account: Doc<"crm_accounts">) {
  await ctx.db.delete(account._id);
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "account.deleted",
    aggregateType: "account",
    aggregateId: account._id,
    detail: `Deleted account ${account.name}.`,
  });
}

export const ensureSeedData = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireAccountEditor(ctx);
    const existing = await ctx.db.query("crm_accounts").take(1);
    if (existing.length > 0) {
      return { seeded: false };
    }

    for (const account of seedAccounts) {
      const now = new Date().toISOString();
      await ctx.db.insert("crm_accounts", {
        ...account,
        industry: "",
        city: "",
        website: "",
        employeeBand: "",
        notes: "",
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
    }

    return { seeded: true };
  },
});

export const getOverview = query({
  args: {
    filters: v.optional(v.array(accountFilterValidator)),
    search: v.optional(v.string()),
    archiveScope: v.optional(v.union(v.literal("active"), v.literal("archived"))),
  },
  handler: async (ctx, args) => {
    await requireAccountViewer(ctx);
    const scope = normalizeArchiveScope(args.archiveScope);
    const accounts = (await ctx.db.query("crm_accounts").collect()).filter((account) =>
      matchesArchiveScope(account, scope),
    );
    const items = searchAccounts(
      filterAccountsExact(accounts.map(mapAccount), validateAccountFilters(args.filters ?? [])),
      args.search ?? "",
    ).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

    return {
      accounts: items,
      summary: {
        totalAccounts: items.length,
        openDeals: items.reduce((sum, account) => sum + account.openDeals, 0),
        totalDeals: items.reduce((sum, account) => sum + account.dealsCount, 0),
        totalTouchpoints: items.reduce((sum, account) => sum + account.touchpoints, 0),
      },
    };
  },
});

// Reactive record counts for "All Accounts" (active) and each saved Account view of the viewer,
// using the same archive scope, exact filters, and search as getOverview.
export const getSavedViewCounts = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireAccountViewer(ctx);
    const [documents, views] = await Promise.all([
      ctx.db.query("crm_accounts").collect(),
      listUserModuleViews(ctx, viewer._id, "accounts"),
    ]);
    const active = documents.filter((account) => matchesArchiveScope(account, "active")).map(mapAccount);
    const archived = documents
      .filter((account) => matchesArchiveScope(account, "archived"))
      .map(mapAccount);
    return {
      total: active.length,
      views: views.map((view) => {
        const scoped = normalizeArchiveScope(view.options.archiveScope) === "archived" ? archived : active;
        return {
          viewId: view._id,
          total: searchAccounts(
            filterAccountsExact(scoped, sanitizeAccountFilters(view.filters)),
            view.searchText,
          ).length,
        };
      }),
    };
  },
});

export const listAccountFilterOptions = query({
  args: { column: accountFilterColumnValidator },
  handler: async (ctx, args) => {
    await requireAccountViewer(ctx);
    const accounts = (await ctx.db.query("crm_accounts").collect())
      .filter((account) => !isRecordArchived(account))
      .map(mapAccount);
    const values = new Set<string>();
    for (const account of accounts) {
      const value = String(account[args.column] ?? "").trim();
      if (value) values.add(value);
    }
    return Array.from(values).sort((left, right) =>
      left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }),
    );
  },
});

export const listAccountOptions = query({
  args: {},
  handler: async (ctx) => {
    await requireAccountViewer(ctx);
    const accounts = await ctx.db.query("crm_accounts").collect();
    return accounts
      .filter((account) => !isRecordArchived(account))
      .map((account) => ({
        id: account._id,
        name: account.name,
        contactName: account.contactName,
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  },
});

export const listAccountsForExport = query({
  args: {},
  handler: async (ctx) => {
    await requireAccountViewer(ctx);
    const accounts = await ctx.db.query("crm_accounts").collect();
    return accounts
      .filter((account) => !isRecordArchived(account))
      .map(mapAccount)
      .sort((left, right) =>
        left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
      );
  },
});

export const getMergePreview = query({
  args: { recordIds: v.array(v.id("crm_accounts")) },
  handler: async (ctx, args) => {
    await requireAccountViewer(ctx);
    const ids = Array.from(new Set(args.recordIds));
    if (ids.length < 2 || ids.length > 3)
      throw new ConvexError("Select two or three accounts to merge.");
    const documents = await Promise.all(ids.map((id) => ctx.db.get(id)));
    if (documents.some((document) => !document))
      throw new ConvexError("One of the selected accounts no longer exists.");
    const records = documents.map((document) => ({
      id: String(document!._id),
      ...document!,
      label: document!.name,
    }));
    const signals = sharedMergeSignals(records, [
      { field: "name", label: "Account name" },
      { field: "website", label: "Website", normalize: normalizeMergeWebsite },
    ]);
    const idSet = new Set(ids.map(String));
    const [contacts, tasks, quotes, invoices, deliveryNotes] = await Promise.all([
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_tasks").collect(),
      ctx.db.query("crm_quotes").collect(),
      ctx.db.query("crm_invoices").collect(),
      ctx.db.query("crm_delivery_notes").collect(),
    ]);
    return {
      records,
      signals,
      likelyDuplicate: signals.length > 0,
      relatedCounts: {
        contacts: contacts.filter((row) => row.accountId && idSet.has(String(row.accountId)))
          .length,
        tasks: tasks.filter(
          (row) => row.linkedEntityType === "account" && idSet.has(row.linkedEntityId),
        ).length,
        documents: [...quotes, ...invoices, ...deliveryNotes].filter(
          (row) => row.sourceAccountId && idSet.has(String(row.sourceAccountId)),
        ).length,
      },
    };
  },
});

export const mergeAccounts = mutation({
  args: {
    recordIds: v.array(v.id("crm_accounts")),
    masterId: v.id("crm_accounts"),
    fieldChoices: v.array(mergeChoiceValidator),
    confirmWeakMatch: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAccountEditor(ctx);
    await requireAccountDeleter(ctx);
    const ids = Array.from(new Set(args.recordIds));
    if (ids.length < 2 || ids.length > 3)
      throw new ConvexError("Select two or three accounts to merge.");
    const documents = await Promise.all(ids.map((id) => ctx.db.get(id)));
    if (documents.some((document) => !document))
      throw new ConvexError("One of the selected accounts no longer exists.");
    const records = documents.map((document) => ({ id: String(document!._id), ...document! }));
    const signals = sharedMergeSignals(records, [
      { field: "name", label: "Account name" },
      { field: "website", label: "Website", normalize: normalizeMergeWebsite },
    ]);
    if (!signals.length && !args.confirmWeakMatch)
      throw new ConvexError(
        "Confirm that these accounts should be merged despite having no strong duplicate match.",
      );
    let patch: Record<string, unknown>;
    try {
      patch = buildMergePatch(
        records,
        String(args.masterId),
        args.fieldChoices.map((choice) => ({
          field: choice.field,
          sourceId: String(choice.sourceId),
        })),
        accountMergeFields,
      );
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "Invalid merge selection.");
    }
    const master = await ctx.db.get(args.masterId);
    if (!master) throw new ConvexError("The master account no longer exists.");
    const duplicateIds = ids.filter((id) => id !== args.masterId);
    const duplicateIdSet = new Set(duplicateIds.map(String));
    const selectedNames = new Set(
      records.map((record) => String(record.name).trim().toLowerCase()).filter(Boolean),
    );
    const now = new Date().toISOString();
    const moved = { contacts: 0, tasks: 0, deals: 0, quotes: 0, invoices: 0, deliveryNotes: 0 };

    const contacts = await ctx.db.query("crm_contacts").collect();
    for (const contact of contacts)
      if (contact.accountId && duplicateIdSet.has(String(contact.accountId))) {
        await ctx.db.patch(contact._id, {
          accountId: args.masterId,
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.contacts += 1;
      }
    const tasks = await ctx.db.query("crm_tasks").collect();
    for (const task of tasks)
      if (task.linkedEntityType === "account" && duplicateIdSet.has(task.linkedEntityId)) {
        await ctx.db.patch(task._id, {
          linkedEntityId: String(args.masterId),
          linkedEntityLabel: String(patch.name),
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.tasks += 1;
      }
    const deals = await ctx.db.query("crm_deals").collect();
    for (const deal of deals)
      if (selectedNames.has(deal.account.trim().toLowerCase())) {
        await ctx.db.patch(deal._id, {
          account: String(patch.name),
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.deals += 1;
      }
    const quotes = await ctx.db.query("crm_quotes").collect();
    for (const row of quotes)
      if (row.sourceAccountId && duplicateIdSet.has(String(row.sourceAccountId))) {
        await ctx.db.patch(row._id, {
          sourceAccountId: args.masterId,
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.quotes += 1;
      }
    const invoices = await ctx.db.query("crm_invoices").collect();
    for (const row of invoices)
      if (row.sourceAccountId && duplicateIdSet.has(String(row.sourceAccountId))) {
        await ctx.db.patch(row._id, {
          sourceAccountId: args.masterId,
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.invoices += 1;
      }
    const deliveryNotes = await ctx.db.query("crm_delivery_notes").collect();
    for (const row of deliveryNotes)
      if (row.sourceAccountId && duplicateIdSet.has(String(row.sourceAccountId))) {
        await ctx.db.patch(row._id, {
          sourceAccountId: args.masterId,
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.deliveryNotes += 1;
      }
    await ctx.db.patch(args.masterId, {
      ...patch,
      updatedAt: now,
      updatedByUserId: actor._id,
    } as Partial<Omit<Doc<"crm_accounts">, "_id" | "_creationTime">>);
    for (const id of duplicateIds) await ctx.db.delete(id);
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "account.merged",
      aggregateType: "account",
      aggregateId: String(args.masterId),
      detail: `Merged ${ids.length} account records into ${String(patch.name)}.`,
      data: {
        mergedIds: duplicateIds.map(String),
        selectedFields: args.fieldChoices.map((choice) => choice.field),
        moved,
      },
      metadata: { source: "accounts" },
    });
    return { masterId: args.masterId, mergedIds: duplicateIds, movedCounts: moved };
  },
});

export const createAccount = mutation({
  args: {
    name: v.string(),
    industry: v.string(),
    website: v.string(),
    city: v.string(),
    employeeBand: v.string(),
    ownerName: v.optional(v.string()),
    ownerUserId: v.optional(v.id("users")),
    notes: v.string(),
    contactName: v.optional(v.string()),
    dealsCount: v.optional(v.number()),
    openDeals: v.optional(v.number()),
    touchpoints: v.optional(v.number()),
    lastContactAt: v.optional(v.string()),
    totalValueZar: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireAccountEditor(ctx);
    const owner = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor: viewer,
    });
    const now = new Date().toISOString();
    const id = await ctx.db.insert("crm_accounts", {
      name: normalizeRequiredText(args.name, "Account name"),
      industry: normalizeOptionalText(args.industry),
      website: normalizeOptionalText(args.website),
      city: normalizeOptionalText(args.city),
      employeeBand: normalizeOptionalText(args.employeeBand),
      ownerName: owner.ownerName,
      notes: normalizeOptionalText(args.notes),
      contactName: normalizeOptionalText(args.contactName),
      dealsCount: normalizeNonNegativeNumber(args.dealsCount),
      openDeals: normalizeNonNegativeNumber(args.openDeals),
      touchpoints: normalizeNonNegativeNumber(args.touchpoints),
      lastContactAt: normalizeOptionalText(args.lastContactAt),
      totalValueZar: normalizeNonNegativeNumber(args.totalValueZar),
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });

    return { id };
  },
});

export const updateAccount = mutation({
  args: {
    accountId: v.id("crm_accounts"),
    name: v.string(),
    industry: v.string(),
    website: v.string(),
    city: v.string(),
    employeeBand: v.string(),
    ownerName: v.optional(v.string()),
    ownerUserId: v.optional(v.id("users")),
    notes: v.string(),
    contactName: v.optional(v.string()),
    dealsCount: v.optional(v.number()),
    openDeals: v.optional(v.number()),
    touchpoints: v.optional(v.number()),
    lastContactAt: v.optional(v.string()),
    totalValueZar: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireAccountEditor(ctx);
    const existing = await ctx.db.get(args.accountId);
    if (!existing) {
      throw new ConvexError("Account not found.");
    }
    if (isRecordArchived(existing)) {
      throw new ConvexError("Restore this account before editing it.");
    }
    const owner = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor: viewer,
      existing: { ownerName: existing.ownerName },
    });

    await ctx.db.patch(args.accountId, {
      name: normalizeRequiredText(args.name, "Account name"),
      industry: normalizeOptionalText(args.industry),
      website: normalizeOptionalText(args.website),
      city: normalizeOptionalText(args.city),
      employeeBand: normalizeOptionalText(args.employeeBand),
      ownerName: owner.ownerName,
      notes: normalizeOptionalText(args.notes),
      contactName: normalizeOptionalText(args.contactName),
      dealsCount: normalizeNonNegativeNumber(args.dealsCount),
      openDeals: normalizeNonNegativeNumber(args.openDeals),
      touchpoints: normalizeNonNegativeNumber(args.touchpoints),
      lastContactAt: normalizeOptionalText(args.lastContactAt),
      totalValueZar: normalizeNonNegativeNumber(args.totalValueZar),
      updatedAt: new Date().toISOString(),
      updatedByUserId: viewer._id,
    });

    return { id: args.accountId };
  },
});

export const deleteAccount = mutation({
  args: {
    accountId: v.id("crm_accounts"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireAccountDeleter(ctx);
    const existing = await ctx.db.get(args.accountId);
    if (!existing) {
      throw new ConvexError("Account not found.");
    }

    await removeAccount(ctx, viewer, existing);
    return { id: args.accountId };
  },
});

export const deleteAccounts = mutation({
  args: { accountIds: v.array(v.id("crm_accounts")) },
  handler: async (ctx, args) => {
    const viewer = await requireAccountDeleter(ctx);
    const accounts = await loadAccountBatch(ctx, args.accountIds);
    for (const account of accounts) await removeAccount(ctx, viewer, account);
    return { deleted: accounts.length };
  },
});

export const setAccountsArchived = mutation({
  args: { accountIds: v.array(v.id("crm_accounts")), archived: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireAccountEditor(ctx);
    const accounts = await loadAccountBatch(ctx, args.accountIds);
    const blocked = accounts.filter(
      (account) => !canActorArchiveRecord(viewer.profileKey, isAccountOwnedByActor(viewer, account)),
    );
    if (blocked.length) {
      throw new ConvexError(
        ownershipRefusalMessage({
          noun: { singular: "account", plural: "accounts" },
          archived: args.archived,
          selectedCount: accounts.length,
          blocked: blocked.map((account) => ({ label: account.name, owner: account.ownerName })),
        }),
      );
    }
    const now = new Date().toISOString();
    let affected = 0;
    let unchanged = 0;
    for (const account of accounts) {
      if (isRecordArchived(account) === args.archived) {
        unchanged += 1;
        continue;
      }
      await ctx.db.patch(account._id, archivePatch(args.archived, viewer._id, now));
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: args.archived ? "account.archived" : "account.restored",
        aggregateType: "account",
        aggregateId: account._id,
        detail: `${args.archived ? "Archived" : "Restored"} account ${account.name}.`,
      });
      affected += 1;
    }
    return { affected, unchanged, forbidden: 0 };
  },
});

export const importAccounts = mutation({
  args: {
    rows: v.array(
      v.object({
        name: v.string(),
        industry: v.string(),
        website: v.string(),
        city: v.string(),
        employeeBand: v.string(),
        totalValueZar: v.number(),
        openDeals: v.number(),
        ownerName: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireAccountEditor(ctx);
    const now = new Date().toISOString();
    const existingAccounts = await ctx.db.query("crm_accounts").collect();
    const ownerUsers = await listAssignableOwnerUsers(ctx);
    const knownIdentityKeys = new Set<string>();
    for (const existingAccount of existingAccounts) {
      addIdentityKeys(knownIdentityKeys, accountDuplicateIdentities(existingAccount));
    }
    let created = 0;
    let duplicates = 0;
    const duplicateReasons = emptyDuplicateReasonCounts();

    for (const row of args.rows) {
      const name = row.name.trim();
      if (!name) {
        continue;
      }

      const website = normalizeOptionalText(row.website);
      const identities = accountDuplicateIdentities({ name, website });
      const duplicateReason = findDuplicateReason(knownIdentityKeys, identities);
      if (duplicateReason) {
        duplicates += 1;
        duplicateReasons[duplicateReason] += 1;
        continue;
      }

      await ctx.db.insert("crm_accounts", {
        name,
        industry: normalizeOptionalText(row.industry),
        website,
        city: normalizeOptionalText(row.city),
        employeeBand: normalizeOptionalText(row.employeeBand),
        ownerName: resolveImportedOwner(ownerUsers, row.ownerName, viewer).ownerName,
        notes: "",
        contactName: "",
        dealsCount: normalizeNonNegativeNumber(row.openDeals),
        openDeals: normalizeNonNegativeNumber(row.openDeals),
        touchpoints: 0,
        lastContactAt: "",
        totalValueZar: normalizeNonNegativeNumber(row.totalValueZar),
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
      addIdentityKeys(knownIdentityKeys, identities);
      created += 1;
    }

    return { created, updated: 0, duplicates, total: created + duplicates, duplicateReasons };
  },
});
