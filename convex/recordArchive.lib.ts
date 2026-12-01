// Shared archive rules for CRM records (Leads, Deals, Contacts, Organizations, Tasks, Accounts).
// Archive is independent of status, idempotent, audited, and reversible. Keep dependency-free:
// the browser imports these rules too.

export const MAX_ARCHIVE_BATCH = 100;

export type ArchiveScope = "active" | "archived";

export type ArchivableRecord = { archivedAt?: string | null };

export function isRecordArchived(record: ArchivableRecord) {
  return Boolean(record.archivedAt);
}

export function matchesArchiveScope(record: ArchivableRecord, scope: ArchiveScope = "active") {
  return scope === "archived" ? isRecordArchived(record) : !isRecordArchived(record);
}

export function normalizeArchiveScope(value: string | null | undefined): ArchiveScope {
  return value === "archived" ? "archived" : "active";
}

// Managers and administrators may archive any record; everyone else only records they own.
export function canArchiveAnyRecord(profileKey: string) {
  return profileKey === "admin" || profileKey === "sales_manager";
}

export function canActorArchiveRecord(profileKey: string, ownedByActor: boolean) {
  return canArchiveAnyRecord(profileKey) || ownedByActor;
}

export function uniqueArchiveBatch<T extends string>(ids: readonly T[]) {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return { ids: unique, error: "Select at least one record." } as const;
  if (unique.length > MAX_ARCHIVE_BATCH) {
    return { ids: unique, error: `Archive batches are limited to ${MAX_ARCHIVE_BATCH} records.` } as const;
  }
  return { ids: unique, error: null } as const;
}

export function archivePatch<TUserId extends string>(archived: boolean, actorUserId: TUserId, now: string) {
  return archived
    ? { archivedAt: now, archivedByUserId: actorUserId }
    : { archivedAt: undefined, archivedByUserId: undefined };
}

export function archiveSummary(result: { affected: number; unchanged: number; forbidden: number }, archived: boolean) {
  const verb = archived ? "archived" : "restored";
  const parts = [`${result.affected} ${verb}`];
  if (result.unchanged) parts.push(`${result.unchanged} already ${verb}`);
  if (result.forbidden) parts.push(`${result.forbidden} not yours to ${archived ? "archive" : "restore"}`);
  return `${parts.join(", ")}.`;
}

export type BlockedArchiveRecord = { label: string; owner?: string | null };

const MAX_NAMED_BLOCKED_RECORDS = 3;

// Explains exactly why an owner-only archive/restore batch was refused, naming the blocked records.
export function ownershipRefusalMessage(input: {
  noun: { singular: string; plural: string };
  archived: boolean;
  selectedCount: number;
  blocked: BlockedArchiveRecord[];
}) {
  const verb = input.archived ? "archive" : "restore";
  const { singular, plural } = input.noun;
  const blockedCount = input.blocked.length;
  const named = input.blocked
    .slice(0, MAX_NAMED_BLOCKED_RECORDS)
    .map((record) => {
      const label = record.label.trim() || `Untitled ${singular}`;
      const owner = record.owner?.trim();
      return owner ? `"${label}" (owner: ${owner})` : `"${label}" (no owner set)`;
    })
    .join(", ");
  const more = blockedCount > MAX_NAMED_BLOCKED_RECORDS ? ` and ${blockedCount - MAX_NAMED_BLOCKED_RECORDS} more` : "";
  const which =
    blockedCount === input.selectedCount
      ? blockedCount === 1
        ? `The selected ${singular} belongs to someone else`
        : `All ${blockedCount} selected ${plural} belong to someone else`
      : `${blockedCount} of the ${input.selectedCount} selected ${plural} ${blockedCount === 1 ? "belongs" : "belong"} to someone else`;
  return `Nothing was ${verb}d. ${which}: ${named}${more}. Sales users can only ${verb} ${plural} they own. Deselect ${blockedCount === 1 ? "it" : "them"} and try again, or ask a sales manager or administrator to ${verb} ${blockedCount === 1 ? "it" : "them"}.`;
}
