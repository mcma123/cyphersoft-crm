import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { dealLeadFields, type DealLeadDetails, type DealLeadField } from "../domain/deal-lead-fields";
import { formatLeadTerm } from "@/features/leads/domain";

export function DealLeadFields({ values, onChange, disabled, errors = {}, prefix }: {
  values: DealLeadDetails;
  onChange: (name: DealLeadField, value: string) => void;
  disabled?: boolean;
  errors?: Record<string, string>;
  prefix: string;
}) {
  return dealLeadFields.map(field => (
    <div key={field.name} className="space-y-2">
      <Label htmlFor={`${prefix}-${field.name}`}>{field.label}</Label>
      {"options" in field ? (
        <Select value={values[field.name] ?? ""} onValueChange={value => onChange(field.name, value)} disabled={disabled}>
          <SelectTrigger id={`${prefix}-${field.name}`}><SelectValue placeholder={`Select ${field.label.toLowerCase()}`} /></SelectTrigger>
          <SelectContent>{field.options.map(option => (
            <SelectItem key={option} value={option}>{field.name === "terms" ? formatLeadTerm(option) : option}</SelectItem>
          ))}</SelectContent>
        </Select>
      ) : "readOnly" in field ? (
        <Input id={`${prefix}-${field.name}`} value={values[field.name] || "Not yet"} readOnly disabled />
      ) : <Input id={`${prefix}-${field.name}`} type={"type" in field ? field.type : "text"}
        min={"type" in field && field.type === "number" ? 0 : undefined}
        value={values[field.name] ?? ""} disabled={disabled} onChange={event => onChange(field.name, event.target.value)} />}
      {errors[field.name] ? <p className="text-xs text-destructive">{errors[field.name]}</p> : null}
    </div>
  ));
}

export type DealOwnerOption = { id: string; fullName: string; username: string };
export function DealOwnerSelect({ id, value, owners, onChange, disabled, legacyName }: {
  id: string; value: string; owners: DealOwnerOption[]; onChange: (id: string) => void; disabled?: boolean; legacyName?: string;
}) {
  return <Select value={value} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger id={id}><SelectValue placeholder={legacyName || "Select lead owner (defaults to you)"} /></SelectTrigger>
    <SelectContent>{owners.map(owner => <SelectItem key={owner.id} value={owner.id}>{owner.fullName} ({owner.username})</SelectItem>)}</SelectContent>
  </Select>;
}
