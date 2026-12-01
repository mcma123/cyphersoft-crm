import { useEffect, useMemo, useState } from "react";
import {
  BulkFieldUpdateDialog,
  type BulkFieldUpdate,
  type BulkUpdateFieldDef,
} from "@/components/bulk-field-update-dialog";
import {
  LEAD_BULK_PROBABILITIES,
  MAX_LEAD_BULK_NOTE_LENGTH,
  LEAD_BULK_ORGANIZATION_TYPES,
  LEAD_BULK_STATUSES,
  LEAD_BULK_UPDATE_LABELS,
} from "../../../../convex/leadBulkUpdate.lib";
import { formatProbability } from "../../../../convex/leadProbability.lib";
import { LOSS_REASONS } from "../../../../convex/lossReasons.lib";
import { LEAD_SOURCES } from "../../../../convex/leadSources.lib";
import { useLeadOrganizationOptions } from "./use-leads-page";
import { useAddRecordTag, useRecordTagOptions } from "@/features/dropdown-options/ui/record-tag-select";
import { useDropdownOptions } from "@/features/dropdown-options/ui/use-dropdown-options";
import { useProductInterestOptions } from "@/features/dropdown-options/ui/product-interest-select";
import {
  LeadBulkFollowUpDialog,
  LeadBulkModeSwitch,
  type LeadBulkMode,
  type LeadFollowUpTaskValues,
} from "./lead-bulk-follow-up-dialog";

// Sentinel for "clear this field" in selects (Radix selects cannot use an empty value).
const CLEAR = "__clear__";

export function LeadBulkUpdateDialog({
  open,
  onOpenChange,
  selectedCount,
  owners,
  canAssign,
  canViewOrganizations,
  onApply,
  onCreateFollowUps,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCount: number;
  owners: Array<{ id: string; fullName: string; isCurrentUser: boolean }>;
  canAssign: boolean;
  canViewOrganizations: boolean;
  onApply: (updates: BulkFieldUpdate[]) => Promise<void>;
  /** Shows the "Create follow-up task" mode; omit for users who cannot create tasks. */
  onCreateFollowUps?: (values: LeadFollowUpTaskValues) => Promise<void>;
}) {
  const [mode, setMode] = useState<LeadBulkMode>("fields");
  useEffect(() => {
    if (open) setMode("fields");
  }, [open]);
  const organizations = useLeadOrganizationOptions(open && canViewOrganizations);
  const tagOptions = useRecordTagOptions(open);
  const addTag = useAddRecordTag();
  const sourceOptions = useDropdownOptions("leadSource", open);
  const lossReasonOptions = useDropdownOptions("lossReason", open);
  // Managed list + Active catalogue products, same as the lead pop-up.
  const productOptions = useProductInterestOptions(open);
  const tagKey = [tagOptions, sourceOptions, lossReasonOptions, productOptions].map((list) => list?.join("|") ?? "").join("||");

  const fields = useMemo<BulkUpdateFieldDef[]>(() => {
    const result: BulkUpdateFieldDef[] = [
      {
        key: "status",
        label: "Lead status",
        type: "select",
        options: LEAD_BULK_STATUSES.map((status) => ({ value: status, label: status })),
      },
      {
        // The lead's opportunity probability; can move down (e.g. back to 0%) as well as up.
        key: "probability",
        label: LEAD_BULK_UPDATE_LABELS.probability,
        type: "select",
        options: LEAD_BULK_PROBABILITIES.map((value) => ({ value, label: formatProbability(value) })),
      },
      {
        // Appends the same attributed note to each lead's Lead notes (e.g. one district meeting).
        key: "note",
        label: LEAD_BULK_UPDATE_LABELS.note,
        type: "textarea",
        maxLength: MAX_LEAD_BULK_NOTE_LENGTH,
        placeholder: "e.g. Met at the district meeting – interested in the same product",
      },
    ];
    if (canAssign && owners.length) {
      result.push({
        key: "owner",
        label: "Lead owner",
        type: "select",
        options: owners.map((owner) => ({
          value: owner.id,
          label: owner.isCurrentUser ? `${owner.fullName} (me)` : owner.fullName,
        })),
      });
    }
    result.push(
      {
        key: "source",
        label: "Lead source",
        type: "select",
        options: (sourceOptions ?? LEAD_SOURCES).map((source) => ({ value: source, label: source })),
      },
    );
    if (canViewOrganizations) {
      result.push({
        key: "organization",
        label: "Organization",
        type: "select",
        options: [
          { value: CLEAR, label: "No organization (unlink)" },
          ...organizations.map((organization) => ({ value: organization.id, label: organization.name })),
        ],
      });
    }
    result.push(
      {
        key: "terms",
        label: "Terms",
        type: "select",
        options: [
          { value: "Third term", label: "Three Term" },
          { value: "Fourth term", label: "Four Term" },
          { value: CLEAR, label: "Not set (clear)" },
        ],
      },
      {
        key: "lossReason",
        label: LEAD_BULK_UPDATE_LABELS.lossReason,
        type: "select",
        options: [
          { value: CLEAR, label: "No reason (clear)" },
          ...(lossReasonOptions ?? LOSS_REASONS).map((reason) => ({ value: reason, label: reason })),
        ],
      },
      { key: "rating", label: LEAD_BULK_UPDATE_LABELS.rating, type: "text", allowEmpty: true, placeholder: "e.g. Hot, Warm, Cold" },
      {
        key: "organizationType",
        label: LEAD_BULK_UPDATE_LABELS.organizationType,
        type: "select",
        options: [
          { value: CLEAR, label: "Not set (clear)" },
          ...LEAD_BULK_ORGANIZATION_TYPES.map((type) => ({ value: type, label: type })),
        ],
      },
      { key: "state", label: LEAD_BULK_UPDATE_LABELS.state, type: "text", allowEmpty: true },
      {
        key: "tag",
        label: LEAD_BULK_UPDATE_LABELS.tag,
        type: "combobox",
        allowEmpty: true,
        placeholder: "Choose or type a tag",
        choices: tagOptions ?? [],
        onCreate: addTag,
      },
      {
        key: "productInterested",
        label: LEAD_BULK_UPDATE_LABELS.productInterested,
        type: "select",
        options: [
          { value: CLEAR, label: "Not specified (clear)" },
          ...(productOptions ?? []).map((product) => ({ value: product, label: product })),
        ],
      },
    );
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAssign, canViewOrganizations, owners, organizations, tagKey]);

  const modeSwitch = onCreateFollowUps ? <LeadBulkModeSwitch mode={mode} onModeChange={setMode} /> : null;

  if (onCreateFollowUps && mode === "followUp") {
    return (
      <LeadBulkFollowUpDialog
        open={open}
        onOpenChange={onOpenChange}
        selectedCount={selectedCount}
        modeSwitch={modeSwitch}
        onCreate={onCreateFollowUps}
      />
    );
  }

  return (
    <BulkFieldUpdateDialog
      open={open}
      onOpenChange={onOpenChange}
      fields={fields}
      selectedCount={selectedCount}
      noun={{ singular: "lead", plural: "leads" }}
      headerSlot={
        <div className="space-y-2">
          {modeSwitch}
          <p className="text-xs text-muted-foreground">
            Probability sets each lead&apos;s opportunity stage, up or down. Disqualified leads keep theirs. Later CRM
            activity, such as a system email or a completed demo, can still raise it automatically.
          </p>
          <p className="text-xs text-muted-foreground">
            Note adds the same note to each selected lead&apos;s Lead notes, under your name; existing notes are kept.
          </p>
        </div>
      }
      onApply={(updates) =>
        onApply(updates.map((update) => (update.value === CLEAR ? { ...update, value: "" } : update)))
      }
    />
  );
}
