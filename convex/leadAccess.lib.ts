type LeadAccessActor = {
  id: string;
  fullName: string;
  username: string;
  profileKey: string;
};

type LeadOwnership = {
  ownerUserId?: string | null;
  ownerName?: string | null;
  leadOwner?: string | null;
};

const LEAD_OWNER_DELETE_PROFILES = new Set([
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
]);

const leadViewerProfiles = [
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
  "product_stock_manager",
] as const;

export function canViewLeads(profileKey: string) {
  return leadViewerProfiles.includes(profileKey as (typeof leadViewerProfiles)[number]);
}

function normalizeIdentity(value: string) {
  return value.trim().toLowerCase();
}

export function canDeleteOwnedLeads(profileKey: string) {
  return LEAD_OWNER_DELETE_PROFILES.has(profileKey);
}

export function canDeleteAnyLead(profileKey: string) {
  return profileKey === "admin" || profileKey === "sales_manager";
}

export function isLeadOwnedByActor(actor: LeadAccessActor, lead: LeadOwnership) {
  if (lead.ownerUserId) {
    return lead.ownerUserId === actor.id;
  }

  const actorIdentities = new Set(
    [actor.fullName, actor.username]
      .map(normalizeIdentity)
      .filter((identity) => identity.length > 0),
  );
  return [lead.ownerName, lead.leadOwner].some(
    (owner) => owner && actorIdentities.has(normalizeIdentity(owner)),
  );
}

export function canActorDeleteLead(actor: LeadAccessActor, lead: LeadOwnership) {
  return (
    canDeleteAnyLead(actor.profileKey) ||
    (canDeleteOwnedLeads(actor.profileKey) && isLeadOwnedByActor(actor, lead))
  );
}
