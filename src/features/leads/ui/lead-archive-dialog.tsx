import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export function LeadArchiveDialog({
  open,
  archived,
  selectedCount,
  isSubmitting,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  archived: boolean;
  selectedCount: number;
  isSubmitting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const noun = `${selectedCount} selected lead${selectedCount === 1 ? "" : "s"}`;
  return (
    <AlertDialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {archived ? `Archive ${noun}?` : `Restore ${noun}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {archived
              ? "Archived leads leave lists, counts, search, and campaign audiences but keep their history and can be restored at any time. "
              : "Restored leads return to the active Leads list and can be edited again. "}
            Sales users can {archived ? "archive" : "restore"} only leads assigned to them; managers
            and administrators can act on any lead.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={isSubmitting}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {isSubmitting ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {archived ? "Archiving…" : "Restoring…"}
              </span>
            ) : archived ? (
              "Archive leads"
            ) : (
              "Restore leads"
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
