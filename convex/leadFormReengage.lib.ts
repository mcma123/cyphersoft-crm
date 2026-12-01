// When a lead form submission matches an existing Lead: is it a re-engagement? Import-free for node tests.

/** Campaign key used to compare submissions ("" when the provider gave none). */
export function campaignKey(campaign: string | undefined | null) {
  return (campaign ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * A known person coming back through a campaign they have not submitted on before is re-engaged:
 * the Lead goes back to New and the sales team is emailed. The same campaign again only adds a note.
 */
export function isLeadReengagement(previousCampaigns: readonly (string | undefined | null)[], campaign: string) {
  const key = campaignKey(campaign);
  return !previousCampaigns.some((previous) => campaignKey(previous) === key);
}

/** Converted Leads keep their status (their Deal carries the sale); every other status becomes New. */
export function reengagedLeadStatus<S extends string>(status: S): S | "New" {
  return status === "Converted" ? status : "New";
}

/**
 * The Tag a new lead-form Lead gets: the listed tag whose name appears in the campaign name
 * ("SYS – Customised Organization Apps – November 2026" -> "Organization Apps"); the longest match wins, and no
 * match means no tag.
 */
export function campaignTag(campaignName: string, tagOptions: readonly string[]) {
  const campaign = campaignName.toLowerCase().replace(/\s+/g, " ");
  return (
    [...tagOptions]
      .filter((option) => option.trim().length >= 3 && campaign.includes(option.trim().toLowerCase().replace(/\s+/g, " ")))
      .sort((left, right) => right.trim().length - left.trim().length)[0] ?? undefined
  );
}
