// Dependency-free owner-name rules (also imported by tests and the browser).

export function normalizeOwnerName(value: string | null | undefined) {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

// Exact fullName or username match (case/spacing-insensitive) among the given candidate users.
export function matchOwnerByName<T extends { fullName: string; username: string }>(users: T[], name: string) {
  const normalized = normalizeOwnerName(name);
  if (!normalized) return null;
  return (
    users.find(
      (user) =>
        normalizeOwnerName(user.fullName) === normalized || normalizeOwnerName(user.username) === normalized,
    ) ?? null
  );
}

export function matchesOwnerVariant(value: string | null | undefined, variants: readonly string[]) {
  const normalized = normalizeOwnerName(value);
  return Boolean(normalized) && variants.some((variant) => normalizeOwnerName(variant) === normalized);
}

export function externalDisplayName(user: { fullName: string; emailDisplayName?: string | null }) {
  return user.emailDisplayName?.trim() || user.fullName;
}
