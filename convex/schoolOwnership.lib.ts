const SCHOOL_ASSIGNER_PROFILES = new Set([
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
]);

export function canAssignSchools(profileKey: string) {
  return SCHOOL_ASSIGNER_PROFILES.has(profileKey);
}

type SchoolOwnershipActor = { id: string; fullName: string; username: string };

// Durable owner id wins; legacy rows without one fall back to a normalized owner-name match.
export function isSchoolOwnedByActor(
  actor: SchoolOwnershipActor,
  school: { ownerUserId?: string | null; ownerName: string },
) {
  if (school.ownerUserId) return school.ownerUserId === actor.id;
  const ownerName = school.ownerName.trim().toLowerCase();
  return (
    ownerName.length > 0 &&
    [actor.fullName, actor.username].some((value) => value.trim().toLowerCase() === ownerName)
  );
}

export function isAssignableSchoolOwner(user: { profileKey: string; status: string }) {
  return user.status === "active" && canAssignSchools(user.profileKey);
}
