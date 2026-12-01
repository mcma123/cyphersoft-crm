export const dealLeadFields = [
  { name: "firstName", label: "First Name" },
  { name: "lastName", label: "Last Name" },
  { name: "title", label: "Title" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "mobile", label: "Mobile", type: "tel" },
  { name: "leadStatus", label: "Lead Status", options: ["New", "Working", "Qualified", "Disqualified", "Converted"] },
  { name: "rating", label: "Rating" },
  { name: "firstContactDate", label: "First Contact Date", type: "date" },
  // Set automatically when the lead is contacted (call, email, WhatsApp); shown read-only.
  { name: "lastContactDate", label: "Last Contact Date", readOnly: true },
  { name: "numberOfTimesContacted", label: "No. of Times Contacted", type: "number" },
  { name: "organizationType", label: "Organization Type" },
  { name: "terms", label: "Terms", options: ["Third term", "Fourth term"] },
  { name: "streetAddress", label: "Street Address" },
  { name: "state", label: "Region" },
  { name: "leadConversionTime", label: "Lead Conversion Time", type: "number" },
  { name: "overallSalesDuration", label: "Overall Sales Duration", type: "number" },
] as const;
export type DealLeadField = (typeof dealLeadFields)[number]["name"];
export type DealLeadDetails = Partial<Record<DealLeadField, string>>;
