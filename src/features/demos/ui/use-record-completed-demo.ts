import { useMutation } from "convex/react";
import { ownerSelectionPayload } from "@/hooks/use-assignable-owners";
import { api } from "../../../../convex/_generated/api";
import type { RecordCompletedDemoInput } from "./schedule-demo-dialog";

/**
 * Records an impromptu demo that already happened (demos.recordCompletedDemo): Completed straight
 * away, no meeting or emails, counted on the day it took place. Shared by Demos and Calendar.
 */
export function useRecordCompletedDemo() {
  const recordCompletedDemoMutation = useMutation(api.demos.recordCompletedDemo);

  return async function recordCompletedDemo(input: RecordCompletedDemoInput) {
    const selection = ownerSelectionPayload(input.salespersonUserId);
    return recordCompletedDemoMutation({
      organizationId: input.organizationId as never,
      sourceLeadId: input.sourceLeadId as never,
      sourceDealId: input.sourceDealId as never,
      salespersonUserId: selection.ownerUserId as never,
      salespersonName: selection.ownerName,
      completedDate: input.scheduledDate,
      completedTime: input.scheduledTime || undefined,
      type: input.type || undefined,
      productLabel: input.productLabel,
      attendeeLabels: input.attendeeLabels.length ? input.attendeeLabels : undefined,
      notes: input.notes || undefined,
      outcome: input.outcome,
      nextAction: input.nextAction || undefined,
      followUpDate: input.followUpDate || undefined,
    }) as Promise<{ demoId: string }>;
  };
}
