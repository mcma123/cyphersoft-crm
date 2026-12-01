export type LeadTaskSource = {
  id: string;
  name: string;
  company: string;
  contactName?: string | null;
  // Contacts and Deals reuse the same task action with their own link.
  linkedEntityType?: "lead" | "contact" | "deal";
};

export function buildLeadTaskDefaults(lead: LeadTaskSource) {
  const personOrCompany = lead.name.trim() || lead.company.trim() || "lead";
  // Next actions are Tasks: this dialog is where a Lead's or Deal's next step is recorded.
  const title = `Follow up with ${personOrCompany}`;
  const label = [lead.name.trim(), lead.company.trim()].filter(Boolean).join(" - ");

  return {
    title,
    description: "",
    type: "Follow-up",
    status: "To Do",
    priority: "Medium",
    dueDate: "",
    contactName: lead.contactName?.trim() || lead.name.trim() || undefined,
    linkedEntityType: lead.linkedEntityType ?? ("lead" as const),
    linkedEntityId: lead.id,
    linkedEntityLabel: label || personOrCompany,
  };
}
