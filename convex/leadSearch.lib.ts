const LEAD_SEARCH_FIELDS = [
  "firstName",
  "lastName",
  "contactName",
  "company",
  "email",
  "phone",
  "mobile",
  "leadOwner",
  "leadSource",
  "leadStatus",
] as const;

function normalize(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim().toLocaleLowerCase();
}

export function searchLeads<T extends Record<(typeof LEAD_SEARCH_FIELDS)[number], unknown>>(
  leads: readonly T[],
  search: string,
) {
  const needle = normalize(search);
  if (!needle) return [...leads];

  return leads.filter((lead) => {
    const fullName = normalize(`${String(lead.firstName ?? "")} ${String(lead.lastName ?? "")}`);
    return (
      fullName.includes(needle) ||
      LEAD_SEARCH_FIELDS.some((field) => normalize(lead[field]).includes(needle))
    );
  });
}
