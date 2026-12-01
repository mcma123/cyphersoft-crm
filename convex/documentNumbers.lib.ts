export type DocumentNumberKind = "quote" | "invoice" | "delivery_note" | "statement";

const prefixes: Record<DocumentNumberKind, string> = {
  quote: "QT",
  invoice: "IN",
  delivery_note: "DN",
  statement: "ST",
};

export function formatDocumentNumber(kind: DocumentNumberKind, sequence: number) {
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 9_999) {
    throw new Error(`${kind.replace("_", " ")} number capacity has been reached.`);
  }
  return `${prefixes[kind]}${String(sequence).padStart(4, "0")}`;
}

export function parseDocumentNumber(kind: DocumentNumberKind, value: string | undefined) {
  if (!value) return null;
  const match = new RegExp(`^${prefixes[kind]}(\\d{4})$`).exec(value);
  if (!match) return null;
  const sequence = Number(match[1]);
  return sequence >= 1 ? sequence : null;
}
