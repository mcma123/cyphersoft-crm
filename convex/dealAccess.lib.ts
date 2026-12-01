const dealViewerProfiles = [
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
  "product_stock_manager",
] as const;

const dealEditorProfiles = [
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
] as const;

export function canViewDeals(profileKey: string) {
  return dealViewerProfiles.includes(profileKey as (typeof dealViewerProfiles)[number]);
}

export function canWriteDeals(profileKey: string) {
  return dealEditorProfiles.includes(profileKey as (typeof dealEditorProfiles)[number]);
}

export function canEditDealDetails(profileKey: string) {
  return canViewDeals(profileKey);
}

export function canDeleteDeals(profileKey: string) {
  return canWriteDeals(profileKey);
}

type DealAccessActor = { id: string; fullName: string; username: string };

function normalizeDealIdentity(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase();
}

// A deal is owned through its canonical Lead owner when linked, otherwise its stored owner name.
export function isDealOwnedByActor(
  actor: DealAccessActor,
  deal: { ownerName: string },
  lead?: { ownerUserId?: string | null; ownerName?: string | null; leadOwner?: string | null } | null,
) {
  if (lead?.ownerUserId) return lead.ownerUserId === actor.id;
  const identities = new Set(
    [actor.fullName, actor.username].map(normalizeDealIdentity).filter((identity) => identity.length > 0),
  );
  return [lead?.ownerName, lead?.leadOwner, deal.ownerName].some(
    (owner) => Boolean(owner) && identities.has(normalizeDealIdentity(owner)),
  );
}
