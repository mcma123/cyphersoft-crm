export const ORGANIZATION_REASSIGNMENT_BATCH_SIZE = 100;

export type OrganizationReassignmentResult = {
  reassigned: number;
  unchanged: number;
};

export async function reassignOrganizationsInBatches(
  organizationIds: readonly string[],
  ownerUserId: string,
  reassignBatch: (organizationIds: string[], ownerUserId: string) => Promise<OrganizationReassignmentResult>,
) {
  const uniqueOrganizationIds = Array.from(new Set(organizationIds));
  const totals: OrganizationReassignmentResult = { reassigned: 0, unchanged: 0 };

  for (let index = 0; index < uniqueOrganizationIds.length; index += ORGANIZATION_REASSIGNMENT_BATCH_SIZE) {
    const result = await reassignBatch(
      uniqueOrganizationIds.slice(index, index + ORGANIZATION_REASSIGNMENT_BATCH_SIZE),
      ownerUserId,
    );
    totals.reassigned += result.reassigned;
    totals.unchanged += result.unchanged;
  }

  return totals;
}
