import { SearchSelect } from "@/components/search-select";

export type SalespersonOption = { id: string; name: string };

// Dashboard "Salesperson" filter for Admins and Sales Managers: type a name, pick one, or choose
// "All salespeople". Values are user ids; the server ignores them for everyone else.
export function SalespersonPicker({
  salespeople,
  value,
  onChange,
  className = "w-[220px]",
}: {
  salespeople: readonly SalespersonOption[];
  value: string | null;
  onChange: (salespersonUserId: string | null) => void;
  className?: string;
}) {
  const chosen = salespeople.find((person) => person.id === value);
  return (
    <SearchSelect
      value={chosen?.name ?? "all"}
      onChange={(name) => onChange(salespeople.find((person) => person.name === name)?.id ?? null)}
      options={salespeople.map((person) => person.name)}
      placeholder="All salespeople"
      searchPlaceholder="Type a salesperson…"
      emptyText="No salesperson matches."
      clearLabel="All salespeople"
      clearValue="all"
      aria-label="Filter by salesperson"
      className={className}
    />
  );
}
