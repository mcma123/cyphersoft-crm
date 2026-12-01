export type LeadOwnershipMode = "requested-or-actor" | "actor";

const LEAD_ASSIGNER_PROFILES = new Set([
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
]);

export function canAssignLeads(profileKey: string) {
  return LEAD_ASSIGNER_PROFILES.has(profileKey);
}

export function isAssignableLeadOwner(user: { profileKey: string; status: string }) {
  return user.status === "active" && canAssignLeads(user.profileKey);
}

export function resolveLeadOwner(
  requestedOwner: string | undefined,
  actorName: string,
  mode: LeadOwnershipMode,
) {
  const normalizedActorName = actorName.trim();
  if (mode === "actor") {
    return normalizedActorName;
  }

  return requestedOwner?.trim() || normalizedActorName;
}
