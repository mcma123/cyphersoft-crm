export const ACCOUNT_FILTER_COLUMNS = [
  "name",
  "contactName",
  "dealsCount",
  "openDeals",
  "touchpoints",
  "lastContactAt",
  "totalValueZar",
  "ownerName",
  "industry",
  "city",
  "website",
  "employeeBand",
] as const;

export type AccountFilterColumn = (typeof ACCOUNT_FILTER_COLUMNS)[number];

export type AccountFilter = {
  column: AccountFilterColumn;
  value: string;
};

function normalize(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim().toLocaleLowerCase();
}

export function filterAccountsExact<T extends Record<AccountFilterColumn, unknown>>(
  accounts: readonly T[],
  filters: readonly AccountFilter[],
) {
  if (filters.length === 0) return [...accounts];
  return accounts.filter((account) =>
    filters.every((filter) => normalize(account[filter.column]) === normalize(filter.value)),
  );
}

const ACCOUNT_SEARCH_FIELDS = [
  "name",
  "contactName",
  "ownerName",
  "industry",
  "city",
  "website",
] as const;

export function searchAccounts<T extends Record<(typeof ACCOUNT_SEARCH_FIELDS)[number], unknown>>(
  accounts: readonly T[],
  search: string,
) {
  const needle = normalize(search);
  if (!needle) return [...accounts];
  return accounts.filter((account) =>
    ACCOUNT_SEARCH_FIELDS.some((field) => normalize(account[field]).includes(needle)),
  );
}

function normalizeOwnerIdentity(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase();
}

// Accounts have no durable owner id; ownership matches the owner name to the actor's name or username.
export function isAccountOwnedByActor(
  actor: { fullName?: string | null; username?: string | null },
  account: { ownerName?: string | null },
) {
  const owner = normalizeOwnerIdentity(account.ownerName);
  return (
    owner.length > 0 &&
    [actor.fullName, actor.username].some((identity) => normalizeOwnerIdentity(identity) === owner)
  );
}

// Saved views store free-form filters; keep only known, unique, non-empty account columns.
export function sanitizeAccountFilters(filters: readonly { column: string; value: string }[]) {
  const valid = new Set<string>(ACCOUNT_FILTER_COLUMNS);
  const seen = new Set<string>();
  const result: AccountFilter[] = [];
  for (const filter of filters) {
    const value = filter.value.trim();
    if (!valid.has(filter.column) || !value || seen.has(filter.column)) continue;
    seen.add(filter.column);
    result.push({ column: filter.column as AccountFilterColumn, value });
  }
  return result;
}
