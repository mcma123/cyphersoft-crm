// When a lead came in (crm_leads.receivedAt). Import-free so Node tests can load it.

/** The lead's first ad-form submission: the one that created it, else the earliest of any. */
export function firstSubmittedAt(submissions: readonly { submittedAt: string; outcome: string }[]) {
  const pool = submissions.some((row) => row.outcome === "created")
    ? submissions.filter((row) => row.outcome === "created")
    : submissions;
  return pool.map((row) => row.submittedAt).filter(Boolean).sort()[0];
}
