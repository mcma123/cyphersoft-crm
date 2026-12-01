export const SCHOOL_REASSIGNMENT_BATCH_SIZE = 100;

export type SchoolReassignmentResult = {
  reassigned: number;
  unchanged: number;
};

export async function reassignSchoolsInBatches(
  schoolIds: readonly string[],
  ownerUserId: string,
  reassignBatch: (schoolIds: string[], ownerUserId: string) => Promise<SchoolReassignmentResult>,
) {
  const uniqueSchoolIds = Array.from(new Set(schoolIds));
  const totals: SchoolReassignmentResult = { reassigned: 0, unchanged: 0 };

  for (let index = 0; index < uniqueSchoolIds.length; index += SCHOOL_REASSIGNMENT_BATCH_SIZE) {
    const result = await reassignBatch(
      uniqueSchoolIds.slice(index, index + SCHOOL_REASSIGNMENT_BATCH_SIZE),
      ownerUserId,
    );
    totals.reassigned += result.reassigned;
    totals.unchanged += result.unchanged;
  }

  return totals;
}
