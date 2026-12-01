import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

export type AssignableOwner = {
  id: string;
  fullName: string;
  username: string;
  initials: string;
  isCurrentUser: boolean;
};

// Active CRM users who can own records; the current user is listed first.
export function useAssignableOwners(enabled = true) {
  return (useQuery(api.users.listAssignableOwners, enabled ? {} : "skip") ?? []) as AssignableOwner[];
}

const LEGACY_PREFIX = "legacy:";

// Select options for EntityFormDialog-style forms; a legacy (non-user) owner stays visible but unselectable.
export function ownerSelectOptions(owners: AssignableOwner[], legacyOwnerName?: string | null) {
  const options = owners.map((owner) => ({
    value: owner.id,
    label: owner.isCurrentUser ? `${owner.fullName} (me)` : owner.fullName,
  }));
  const legacy = legacyOwnerName?.trim();
  if (legacy && !owners.some((owner) => owner.fullName.trim().toLowerCase() === legacy.toLowerCase())) {
    options.push({ value: `${LEGACY_PREFIX}${legacy}`, label: `${legacy} (current, not a CRM user)` });
  }
  return options;
}

export function ownerIdForName(owners: AssignableOwner[], name: string | null | undefined) {
  const normalized = (name ?? "").trim().toLowerCase();
  return (
    owners.find(
      (owner) =>
        owner.fullName.trim().toLowerCase() === normalized || owner.username.trim().toLowerCase() === normalized,
    )?.id ?? ""
  );
}

// Initial select value for an existing record: its user id, else the legacy owner name marker.
export function ownerSelectValue(owners: AssignableOwner[], ownerUserId?: string | null, ownerName?: string | null) {
  if (ownerUserId && owners.some((owner) => owner.id === ownerUserId)) return ownerUserId;
  const byName = ownerIdForName(owners, ownerName);
  if (byName) return byName;
  return ownerName?.trim() ? `${LEGACY_PREFIX}${ownerName.trim()}` : "";
}

// Mutation payload for a selected owner: a user id, or the unchanged legacy name (kept by the server).
export function ownerSelectionPayload(value: string | null | undefined) {
  if (!value) return {};
  if (value.startsWith(LEGACY_PREFIX)) return { ownerName: value.slice(LEGACY_PREFIX.length) };
  return { ownerUserId: value };
}
