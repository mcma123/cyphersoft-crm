import { LossReasonSelect } from "./loss-reason-select";
import { DealLeadFields, DealOwnerSelect } from "./deal-lead-fields";
import { useAssignableLeadOwners } from "@/features/leads/ui/use-leads-page";
import { useSession } from "@/lib/use-session";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { RecordTagSelect } from "@/features/dropdown-options/ui/record-tag-select";
import { DropdownOptionSelect } from "@/features/dropdown-options/ui/dropdown-option-select";
import {
  DEAL_PIPELINE_STAGES,
  isManualStageChoice,
  isManualStatusChoice,
  DEAL_STAGE_PROBABILITY,
  dealStageLabel,
  DEAL_STATUSES,
  classificationForStage,
  classificationForStatus,
  type DealStage,
  type DealStatus,
  type Deal,
  type UpsertDealCommand,
} from "@/features/deals/domain/deal";

type DealFormDialogProps = {
  open: boolean;
  mode: "create" | "edit";
  deal?: Deal | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: UpsertDealCommand) => void | Promise<void>;
};

type FormValues = Record<string, string>;

function getInitialValues(deal?: Deal | null): FormValues {
  if (!deal) {
    return {
      name: "",
      account: "",
      contactName: "",
      contactEmail: "",
      stage: "Quote Pending Approval",
      status: "On Track",
      value: "",
      probability: "40",
      closeDate: "",
      owner: "",
      description: "",
      leadSource: "Website",
      lossReason: "",
      tag: "",
      quantity: "1",
      productId: "none",
    };
  }

  return {
    name: deal.name,
    account: deal.account,
    contactName: deal.contactName,
    contactEmail: deal.contactEmail,
    stage: deal.stage,
    status: deal.status,
    value: `${deal.value}`,
    probability: `${deal.probability}`,
    closeDate: deal.closeDate,
    owner: deal.owner,
    description: deal.description,
    leadSource: deal.leadSource,
    lossReason: deal.lossReason,
    tag: deal.tag ?? "",
    quantity: `${deal.quantity}`,
    productId: deal.productId ?? "none",
  };
}

export function DealFormDialog({ open, mode, deal, onOpenChange, onSubmit }: DealFormDialogProps) {
  const { can } = useSession();
  const canEditLead = can("leads", "edit");
  const ownerOptions = useAssignableLeadOwners(open && canEditLead);
  const [leadDetails, setLeadDetails] = useState(deal?.leadDetails ?? {});
  const [ownerUserId, setOwnerUserId] = useState(deal?.ownerUserId ?? "");
  const [values, setValues] = useState<FormValues>(getInitialValues(deal));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setValues(getInitialValues(deal));
      setLeadDetails(deal?.leadDetails ?? (mode === "create" ? { leadStatus: "New", rating: "Warm" } : {}));
      setOwnerUserId(deal?.ownerUserId ?? "");
      setErrors({});
    }
  }, [deal, open]);

  function setField(name: string, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) {
      setErrors((current) => ({ ...current, [name]: "" }));
    }
  }

  function setStage(stage: DealStage) {
    setValues((current) => {
      const classification = classificationForStage(stage, current.status as DealStatus);
      return {
        ...current,
        stage: classification.stage,
        status: classification.status,
        probability: String(classification.probability),
      };
    });
  }

  function setStatus(status: DealStatus) {
    setValues((current) => {
      const classification = classificationForStatus(status, current.stage as DealStage);
      return {
        ...current,
        stage: classification.stage,
        status: classification.status,
        probability: String(classification.probability),
      };
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!values.name.trim()) {
      nextErrors.name = "Deal name is required.";
    }

    if (!values.account.trim()) {
      nextErrors.account = "Account is required.";
    }

    if (
      values.contactEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.contactEmail.trim())
    ) {
      nextErrors.contactEmail = "Invalid email address.";
    }

    if (mode === "create") {
      if (!leadDetails.firstName?.trim()) nextErrors.firstName = "First name is required.";
      if (!leadDetails.lastName?.trim()) nextErrors.lastName = "Last name is required.";
      if (!values.contactEmail.trim()) nextErrors.contactEmail = "Email is required.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    await onSubmit({
      leadDetails: canEditLead ? leadDetails : undefined,
      ownerUserId: canEditLead ? ownerUserId : undefined,
      name: values.name,
      account: values.account,
      contactName: values.contactName,
      contactEmail: values.contactEmail,
      stage: values.stage,
      status: values.status,
      value: values.value,
      probability: values.probability,
      closeDate: values.closeDate,
      owner: values.owner,
      description: values.description,
      leadSource: values.leadSource,
      lossReason: values.lossReason,
      tag: values.tag,
      quantity: values.quantity,
      productId: values.productId === "none" ? "" : values.productId,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add a deal" : "Edit deal"}</DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Create a new pipeline opportunity."
              : "Update the deal details, stage, and follow-up plan."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Deal name" htmlFor="name" error={errors.name}>
              <Input
                id="name"
                value={values.name}
                onChange={(event) => setField("name", event.target.value)}
                placeholder="e.g. Standard Bank - Core upgrade"
              />
            </Field>
            <Field label="Company" htmlFor="account" error={errors.account}>
              <Input
                id="account"
                disabled={!canEditLead}
                value={values.account}
                onChange={(event) => setField("account", event.target.value)}
                placeholder="e.g. Standard Bank"
              />
            </Field>
            <Field label="Contact's Name" htmlFor="contactName">
              <Input
                id="contactName"
                disabled={!canEditLead}
                value={values.contactName}
                onChange={(event) => setField("contactName", event.target.value)}
                placeholder="e.g. Lebo Mokoena"
              />
            </Field>
            <Field label="Email" htmlFor="contactEmail" error={errors.contactEmail}>
              <Input
                id="contactEmail"
                disabled={!canEditLead}
                type="email"
                value={values.contactEmail}
                onChange={(event) => setField("contactEmail", event.target.value)}
                placeholder="name@company.co.za"
              />
            </Field>
            <DealLeadFields prefix="deal-create-lead" values={leadDetails} disabled={!canEditLead}
              errors={errors} onChange={(name, value) => { setLeadDetails(current => ({ ...current, [name]: value })); setErrors(current => ({ ...current, [name]: "" })); }} />
            <Field label="Stage" htmlFor="stage">
              <Select value={values.stage} onValueChange={(value) => setStage(value as DealStage)}>
                <SelectTrigger id="stage">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEAL_PIPELINE_STAGES.map((stage) => (
                    <SelectItem key={stage} value={stage} disabled={!isManualStageChoice(stage, (deal?.stage ?? ""))}>
                      {dealStageLabel(stage)} ({DEAL_STAGE_PROBABILITY[stage]}%)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Status" htmlFor="status">
              <Select
                value={values.status}
                onValueChange={(value) => setStatus(value as DealStatus)}
              >
                <SelectTrigger id="status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEAL_STATUSES.map((status) => (
                    <SelectItem key={status} value={status} disabled={!isManualStatusChoice(status, (deal?.status ?? ""))}>
                      {status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Value (ZAR)" htmlFor="value">
              <Input
                id="value"
                disabled={Boolean(deal?.sourceQuoteId)}
                type="number"
                min="0"
                value={values.value}
                onChange={(event) => setField("value", event.target.value)}
                placeholder="980000"
              />
              {deal?.sourceQuoteId && <p className="text-xs text-muted-foreground">Value comes from the linked quote.</p>}
            </Field>
            <Field label="Probability" htmlFor="probability">
              <Input id="probability" value={`${values.probability}%`} readOnly disabled />
            </Field>
            <Field label="Close date" htmlFor="closeDate">
              <Input
                id="closeDate"
                type="date"
                value={values.closeDate}
                onChange={(event) => setField("closeDate", event.target.value)}
              />
            </Field>
            <Field label="Lead Owner" htmlFor="owner">
              <DealOwnerSelect id="owner" value={ownerUserId} legacyName={values.owner}
                owners={ownerOptions.owners.map(owner => ({ ...owner, id: String(owner.id) }))}
                disabled={!canEditLead || ownerOptions.isLoading} onChange={setOwnerUserId} />
            </Field>
            <Field label="Lead Source" htmlFor="leadSource">
              <DropdownOptionSelect
                field="leadSource"
                id="leadSource"
                disabled={!canEditLead}
                value={values.leadSource}
                current={deal?.leadSource}
                onChange={(value) => setField("leadSource", value)}
                placeholder="Select a lead source"
                emptyLabel="No source"
              />
            </Field>
            <Field label="Loss reason" htmlFor="lossReason">
              <LossReasonSelect
                id="lossReason"
                value={values.lossReason}
                original={deal?.lossReason}
                onChange={(value) => setField("lossReason", value)}
              />
            </Field>
            <Field label="Tag" htmlFor="tag">
              <RecordTagSelect
                id="tag"
                value={values.tag}
                current={deal?.tag}
                onChange={(value) => setField("tag", value)}
              />
            </Field>
            <Field label="Quantity" htmlFor="quantity">
              <Input
                id="quantity"
                type="number"
                min="1"
                value={values.quantity}
                onChange={(event) => setField("quantity", event.target.value)}
              />
            </Field>
            <div className="md:col-span-2">
              <Field
                label={mode === "edit" && deal?.sourceLeadId ? "Lead source details" : "Description"}
                htmlFor="description"
              >
                <Textarea
                  id="description"
                  // An existing Lead's source details are read-only; notes go in Lead notes.
                  disabled={!canEditLead || (mode === "edit" && Boolean(deal?.sourceLeadId))}
                  rows={4}
                  value={values.description}
                  onChange={(event) => setField("description", event.target.value)}
                  placeholder="Key opportunity context and notes."
                />
              </Field>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{mode === "create" ? "Create deal" : "Save changes"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  htmlFor,
  children,
  error,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  error?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
