import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDropdownOptions } from "@/features/dropdown-options/ui/use-dropdown-options";
import { LOSS_REASONS, lossReasonOptions } from "../../../../convex/lossReasons.lib";

/**
 * The lead pop-up's Archive step: asks why the lead is being archived (Reason for Loss, required).
 * Confirming marks the lead Disqualified and moves it to Archived (`leads.archiveLeadAsLost`).
 */
export function LeadArchiveReasonDialog({
  open,
  company,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  company: string;
  onOpenChange: (open: boolean) => void;
  /** Resolves true when the lead was archived (the dialog then closes). */
  onConfirm: (lossReason: string) => Promise<boolean>;
}) {
  const managedLossReasons = useDropdownOptions("lossReason", open);
  const [reason, setReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason("");
      setIsSubmitting(false);
    }
  }, [open]);

  const options = lossReasonOptions(undefined, managedLossReasons ?? LOSS_REASONS);

  async function confirm() {
    if (!reason) return;
    setIsSubmitting(true);
    const archived = await onConfirm(reason);
    setIsSubmitting(false);
    if (archived) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (isSubmitting ? null : onOpenChange(next))}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Archive lead</DialogTitle>
          <DialogDescription>
            Why is {company || "this lead"} being archived? It will be marked Disqualified and moved from Leads to
            Archived. You can restore it later.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="lead-archive-reason">Reason for Loss</Label>
          <Select value={reason} onValueChange={setReason} disabled={isSubmitting}>
            <SelectTrigger id="lead-archive-reason" aria-label="Reason for Loss">
              <SelectValue placeholder="Choose a reason" />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void confirm()} disabled={!reason || isSubmitting}>
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Archive
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
