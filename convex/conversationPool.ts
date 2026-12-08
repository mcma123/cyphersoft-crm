// The queue that runs AI summaries and playbook scoring for conversations. A small fixed number run
// at once so a backlog (for example a day of meetings arriving together) never crowds out the rest of
// the CRM. Processing overwrites its own results, so a failed run is safe to retry.
import { Workpool } from "@convex-dev/workpool";
import { components } from "./_generated/api";

export const conversationPool = new Workpool(components.conversationWorkpool, {
  maxParallelism: 5,
  retryActionsByDefault: true,
  defaultRetryBehavior: { maxAttempts: 3, initialBackoffMs: 30_000, base: 2 },
});
