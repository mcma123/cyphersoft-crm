/** Calendar arithmetic on the durable creation date; edits never extend the deadline. */
export function quoteDueDate(createdAt: string) {
  const date = new Date(`${createdAt.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new Error("Quote creation date is invalid.");
  date.setUTCDate(date.getUTCDate() + 30);
  return date.toISOString().slice(0, 10);
}
