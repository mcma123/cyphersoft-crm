import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { Loader2, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { useSession } from "@/lib/use-session";
import { LeadDetailPanel, type LeadRow } from "./lead-detail-sheet";
import { leadPayload, useAssignableLeadOwners, useLeadById } from "./use-leads-page";

/**
 * Who to call, at the top of the Task pop-up: contact name and organization, Mobile and Phone as click-to-call links,
 * and email. A Call or Follow-up task is a reminder only; the salesperson calls the number themselves.
 */
export function LeadCallStrip({ leadId, active }: { leadId: string; active: boolean }) {
  const { can } = useSession();
  const lead = useLeadById(leadId, can("leads") && active);
  if (!lead) return null;
  const name = lead.contactName || [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.company;
  const numbers = [
    { label: "Mobile", value: lead.mobile },
    { label: "Phone", value: lead.phone },
  ].filter((number) => number.value?.trim());
  return (
    <section className="mt-4 rounded-lg border border-primary/30 bg-primary/5 p-4" aria-label="Call this lead">
      <div className="text-sm font-semibold">{name}</div>
      {lead.company && lead.company !== name ? (
        <div className="text-xs text-muted-foreground">{lead.company}</div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {numbers.length ? (
          numbers.map((number) => (
            <Button key={number.label} size="sm" className="gap-2" asChild>
              <a href={`tel:${number.value.replace(/[^\d+]/g, "")}`}>
                <Phone className="h-4 w-4" /> {number.label}: {number.value}
              </a>
            </Button>
          ))
        ) : (
          <span className="text-sm text-muted-foreground">No phone number on this lead. Add one below and save.</span>
        )}
        {lead.email ? (
          <Button size="sm" variant="outline" className="gap-2" asChild>
            <a href={`mailto:${lead.email}`}>
              <Mail className="h-4 w-4" /> {lead.email}
            </a>
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * The full Leads pop-up for one lead, loaded by id, for use inside another pop-up (the Task pop-up's linked
 * lead). Same actions, permissions and server rules as on Leads: edit and save details, WhatsApp, email,
 * Add Call, demo booking, notes, opportunity stage, quote, convert, archive.
 */
export function LinkedLeadPanel({
  leadId,
  active,
  meetingAction,
  taskAction,
  onUnsavedChange,
  afterActions,
}: {
  leadId: string;
  active: boolean;
  meetingAction?: (lead: LeadRow) => ReactNode;
  taskAction?: (lead: LeadRow) => ReactNode;
  onUnsavedChange?: (dirty: boolean) => void;
  /** Rendered between the lead's action buttons and Lead information; shown even while the lead loads. */
  afterActions?: ReactNode;
}) {
  const navigate = useNavigate();
  const { can, session } = useSession();
  const canView = can("leads");
  const canEdit = can("leads", "edit");
  const canAssign = can("leads", "assign");
  const lead = useLeadById(leadId, canView && active);
  const owners = useAssignableLeadOwners(canAssign && active);
  const updateLead = useMutation(api.leads.updateLead);
  const logLeadActivity = useMutation(api.leads.logLeadActivity);
  const classifyLeadOpportunities = useMutation(api.leads.classifyLeadOpportunities);
  const recordWhatsApp = useMutation(api.leads.recordLeadWhatsAppContact);
  const archiveLeadAsLost = useMutation(api.leads.archiveLeadAsLost);
  const convertLeadToDeal = useMutation(api.deals.convertLeadToDeal);

  if (!canView || !lead) {
    return (
      <>
        {afterActions}
        <p className="mt-6 flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          {!canView ? (
            "You can't view Leads."
          ) : lead === undefined ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Loading lead…
            </>
          ) : (
            "This task's lead was deleted or merged into another lead."
          )}
        </p>
      </>
    );
  }

  const row = lead as LeadRow;
  return (
    <LeadDetailPanel
      lead={row}
      active={active}
      canEdit={canEdit}
      canBookDemo={canEdit && can("demos", "edit") && (Boolean(row.organizationId) || can("organizations", "edit"))}
      currentUserName={session?.name ?? "Current user"}
      ownerOptions={owners.owners.map((owner) => ({ id: String(owner.id), fullName: owner.fullName }))}
      meetingAction={meetingAction?.(row)}
      taskAction={taskAction?.(row)}
      onUnsavedChange={onUnsavedChange}
      afterActions={afterActions}
      onSaveLead={(values) => {
        const ownerUserId = values.ownerUserId?.trim();
        return updateLead({
          leadId: row.id as never,
          ownerUserId: ownerUserId ? (ownerUserId as never) : undefined,
          ...leadPayload(values),
        });
      }}
      onLogActivity={(values) => logLeadActivity({ leadId: row.id as never, ...values })}
      onClassifyOpportunity={async (probability) => {
        try {
          const result = await classifyLeadOpportunities({ leadIds: [row.id as never], probability });
          toast.success("Opportunity classification updated", {
            description: result.changed
              ? `${row.company} is now classified at ${probability}%.`
              : "The opportunity already uses this classification.",
          });
        } catch (error) {
          toast.error("Classification failed", { description: errorMessage(error, "Failed to classify this lead.") });
        }
      }}
      onWhatsAppContact={() =>
        recordWhatsApp({ leadId: row.id as never }).catch((error) => {
          toast.error("WhatsApp activity was not recorded", {
            description: errorMessage(error, "Failed to record WhatsApp contact."),
          });
        })
      }
      onCreateQuote={(opportunityId) =>
        void navigate({
          to: "/quotes",
          search: { section: "quotes", opportunity: opportunityId, organization: row.company } as never,
        })
      }
      onConvert={async () => {
        try {
          const result = await convertLeadToDeal({ leadId: row.id as never });
          toast.success(result.alreadyConverted ? "Lead already converted" : "Lead converted to deal", {
            description: `${row.company} appears in the Deals module once a quote is created for it.`,
          });
        } catch (error) {
          toast.error("Conversion failed", { description: errorMessage(error, "Failed to convert lead to deal.") });
        }
      }}
      onArchive={
        canAssign && !row.archivedAt
          ? async (lossReason) => {
              await archiveLeadAsLost({ leadId: row.id as never, lossReason });
            }
          : undefined
      }
    />
  );
}
