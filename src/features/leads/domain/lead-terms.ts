const leadTermLabels = {
  "Third term": "Three Term",
  "Fourth term": "Four Term",
} as const;

export function formatLeadTerm(value: string) {
  return leadTermLabels[value as keyof typeof leadTermLabels] ?? value;
}
