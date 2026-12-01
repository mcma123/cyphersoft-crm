// Leads Kanban columns and drag rules. Converted is reached only through the Convert
// action (it creates the Deal), so it never accepts a dropped card.
export const LEAD_BOARD_COLUMNS = ["New", "Working", "Qualified", "Disqualified", "Converted"] as const;

export function canDropLeadOnColumn(lead: { status: string }, column: string) {
  return (
    lead.status !== column &&
    lead.status !== "Converted" &&
    column !== "Converted" &&
    (LEAD_BOARD_COLUMNS as readonly string[]).includes(column)
  );
}
