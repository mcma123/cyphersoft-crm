const ORGANIZATION_ASSIGNER_PROFILES = new Set([
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
]);

export function canAssignOrganizations(profileKey: string) {
  return ORGANIZATION_ASSIGNER_PROFILES.has(profileKey);
}

type OrganizationOwnershipActor = { id: string; fullName: string; username: string };

// Durable owner id wins; legacy rows without one fall back to a normalized owner-name match.
export function isOrganizationOwnedByActor(
  actor: OrganizationOwnershipActor,
  organization: { ownerUserId?: string | null; ownerName: string },
) {
  if (organization.ownerUserId) return organization.ownerUserId === actor.id;
  const ownerName = organization.ownerName.trim().toLowerCase();
  return (
    ownerName.length > 0 &&
    [actor.fullName, actor.username].some((value) => value.trim().toLowerCase() === ownerName)
  );
}

export function isAssignableOrganizationOwner(user: { profileKey: string; status: string }) {
  return user.status === "active" && canAssignOrganizations(user.profileKey);
}
