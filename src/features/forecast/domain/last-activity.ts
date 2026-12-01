export function formatLastActivity(value: string | null | undefined, timeZone = "Africa/Johannesburg") {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not recorded";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium", timeStyle: "medium", hourCycle: "h23", timeZone,
  }).format(new Date(value));
}
