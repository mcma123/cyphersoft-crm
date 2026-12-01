function normalizeIdentity(value: string | null | undefined) {
  return (value ?? "").trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

export function buildTaskImportKey(task: {
  title: string;
  dueDate?: string | null;
  ownerName?: string | null;
  linkedEntityLabel?: string | null;
  contactName?: string | null;
}) {
  return [task.title, task.dueDate, task.ownerName, task.linkedEntityLabel, task.contactName]
    .map(normalizeIdentity)
    .join("|");
}
