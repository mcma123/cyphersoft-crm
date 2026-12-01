export function normalizeContactIdentityText(value?: string) {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[\u2018\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function inferContactPosition(title?: string, department?: string) {
  const value = normalizeContactIdentityText([title, department].filter(Boolean).join(" "));

  if (/\b(ceo|chief executive|managing director|md|general manager)\b/.test(value)) {
    return "CEO/Managing Director" as const;
  }
  if (/\b(owner|founder|co founder|proprietor|partner)\b/.test(value)) {
    return "Owner/Director" as const;
  }
  if (/\b(director|chief|cfo|cto|coo|cio|cmo|vp|vice president|head of)\b/.test(value)) {
    return "Director" as const;
  }
  if (/\b(finance|financial|accountant|accounts|bookkeeper|controller|treasury)\b/.test(value)) {
    return "Finance" as const;
  }
  if (/\b(procurement|purchasing|buyer|sourcing)\b/.test(value)) {
    return "Procurement" as const;
  }
  if (/\b(it|information technology|systems|developer|engineer|technical)\b/.test(value)) {
    return "IT" as const;
  }
  if (/\b(operations|ops|logistics|admin|administrator|office)\b/.test(value)) {
    return "Operations" as const;
  }
  if (/\b(sales|business development|account executive|account manager)\b/.test(value)) {
    return "Sales" as const;
  }
  if (/\b(marketing|brand|communications|digital)\b/.test(value)) {
    return "Marketing" as const;
  }
  if (/\b(team lead|team leader|supervisor|coordinator)\b/.test(value)) {
    return "Team Lead" as const;
  }
  if (/\b(manager|head)\b/.test(value)) {
    return "Manager" as const;
  }
  return "Other" as const;
}

export function contactEmailIdentity(email?: string) {
  const normalized = email?.trim().toLowerCase() ?? "";
  return normalized ? `email:${normalized}` : "";
}

export function contactNameAccountIdentity(fullName?: string, accountName?: string) {
  const name = normalizeContactIdentityText(fullName);
  const account = normalizeContactIdentityText(accountName);
  return name && account ? `name:${name}|account:${account}` : "";
}

export function importedContactOwner<TUserId extends string>(actor: {
  _id: TUserId;
  fullName: string;
}) {
  return { ownerUserId: actor._id, ownerName: actor.fullName };
}
