export type DuplicateReason = "email" | "phone" | "name" | "organization" | "website";

export type DuplicateIdentity = {
  key: string;
  reason: DuplicateReason;
};

type LeadIdentityInput = {
  email?: string;
  phone?: string;
  mobile?: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  company?: string;
};

type AccountIdentityInput = {
  name?: string;
  website?: string;
};

export type DuplicateReasonCounts = Record<DuplicateReason, number>;

export function emptyDuplicateReasonCounts(): DuplicateReasonCounts {
  return {
    email: 0,
    phone: 0,
    name: 0,
    organization: 0,
    website: 0,
  };
}

export function normalizeEmail(value?: string) {
  return value?.trim().toLowerCase() ?? "";
}

export function normalizePhone(value?: string) {
  let digits = value?.replace(/\D/g, "") ?? "";
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (/^0\d{9}$/.test(digits)) {
    digits = `27${digits.slice(1)}`;
  }
  return digits.length >= 7 ? digits : "";
}

export function normalizeIdentityText(value?: string) {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeWebsiteHost(value?: string) {
  const raw = value?.trim().toLowerCase();
  if (!raw) return "";

  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return url.hostname.replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return raw
      .replace(/^[a-z]+:\/\//, "")
      .split(/[/?#]/, 1)[0]
      .replace(/^www\./, "")
      .replace(/\.$/, "");
  }
}

function uniqueIdentities(identities: DuplicateIdentity[]) {
  return identities.filter(
    (identity, index) =>
      identities.findIndex((candidate) => candidate.key === identity.key) === index,
  );
}

export function leadDuplicateIdentities(input: LeadIdentityInput): DuplicateIdentity[] {
  const identities: DuplicateIdentity[] = [];
  const email = normalizeEmail(input.email);
  if (email) identities.push({ key: `email:${email}`, reason: "email" });

  for (const value of [input.mobile, input.phone]) {
    const phone = normalizePhone(value);
    if (phone) identities.push({ key: `phone:${phone}`, reason: "phone" });
  }

  const contactName = normalizeIdentityText(
    [input.firstName, input.lastName].filter(Boolean).join(" ") || input.name,
  );
  const company = normalizeIdentityText(input.company);
  if (contactName && company) {
    identities.push({ key: `name:${contactName}|organization:${company}`, reason: "name" });
  } else if (!contactName && company && !email && identities.length === 0) {
    identities.push({ key: `organization:${company}`, reason: "organization" });
  }

  return uniqueIdentities(identities);
}

export function accountDuplicateIdentities(input: AccountIdentityInput): DuplicateIdentity[] {
  const identities: DuplicateIdentity[] = [];
  const name = normalizeIdentityText(input.name);
  const website = normalizeWebsiteHost(input.website);
  if (name) identities.push({ key: `organization:${name}`, reason: "organization" });
  if (website) identities.push({ key: `website:${website}`, reason: "website" });
  return identities;
}

export function findDuplicateReason(
  knownIdentityKeys: ReadonlySet<string>,
  identities: readonly DuplicateIdentity[],
) {
  return identities.find((identity) => knownIdentityKeys.has(identity.key))?.reason ?? null;
}

export function addIdentityKeys(
  knownIdentityKeys: Set<string>,
  identities: readonly DuplicateIdentity[],
) {
  for (const identity of identities) {
    knownIdentityKeys.add(identity.key);
  }
}
