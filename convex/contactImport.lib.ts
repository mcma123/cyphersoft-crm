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

  if (/\b(deputy|vice)\b.*\b(principal|headmaster|head)\b/.test(value)) {
    return "Deputy Principal" as const;
  }
  if (/\b(principal|headmaster|executive head|campus head)\b/.test(value)) {
    return "Principal" as const;
  }
  if (
    /\b(hod|departmental head|head of department|head of academics|head of curriculum|phase head|pre primary head)\b/.test(
      value,
    )
  ) {
    return "Head of Department" as const;
  }
  if (
    /\b(finance|financial|admin|administrator|reception|receptionist|secretary|bursar)\b/.test(
      value,
    )
  ) {
    return "Finance/Admin Officer" as const;
  }
  if (/\b(procurement|purchasing|buyer)\b/.test(value)) {
    return "Procurement Officer" as const;
  }
  if (
    /\b(it coordinator|it manager|head of it|digital learning|information technology|it office)\b/.test(
      value,
    )
  ) {
    return "IT Coordinator" as const;
  }
  if (
    /\b(teacher|educator|teaching|coding|robotics|computer applications technology|cat)\b/.test(
      value,
    )
  ) {
    return "Teacher" as const;
  }
  if (/\b(board|governor|trustee)\b/.test(value)) {
    return "Organization Board Member" as const;
  }
  if (/\b(owner|director|founder)\b/.test(value)) {
    return "Owner/Director" as const;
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
