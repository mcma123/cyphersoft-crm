import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { LeadNotesSection } from "@/features/leads/ui/lead-notes-section";

/** Read-only notes for a lead opened from an Activity report row. */
export function LeadNotesDialog({
  leadId,
  onClose,
}: {
  leadId: string | null;
  onClose: () => void;
}) {
  const lead = useQuery(
    api.leads.getLeadById,
    leadId ? { leadId: leadId as Id<"crm_leads"> } : "skip",
  );
  const person = lead ? [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim() : "";
  const title = lead ? person || lead.contactName || lead.company || "Lead" : "Lead notes";

  return (
    <Dialog open={leadId !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {lead ? lead.company || "Notes written on this lead" : "Notes written on this lead"}
          </DialogDescription>
        </DialogHeader>
        {lead === undefined ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : lead === null ? (
          <p className="text-sm text-muted-foreground">This lead no longer exists.</p>
        ) : (
          <LeadNotesSection leadId={lead.id} notes={lead.notes} canEdit={false} />
        )}
      </DialogContent>
    </Dialog>
  );
}
