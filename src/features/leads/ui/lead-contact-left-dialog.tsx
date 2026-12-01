import { useEffect, useState, type FormEvent } from "react";
import { Loader2, UserRoundX } from "lucide-react";
import { toast } from "sonner";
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
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { isValidLeadContactEmail } from "../../../../convex/leadBulkUpdate.lib";
import { useReplaceLeadContact } from "./use-leads-page";

const EMPTY = { firstName: "", lastName: "", email: "", phone: "", mobile: "", title: "" };

// "Contact left the organization": replace the lead's contact person; the previous contact is kept as a note.
export function LeadContactLeftDialog({
  leadId,
  previousContact,
  open,
  onOpenChange,
}: {
  leadId: string;
  previousContact: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const replaceLeadContact = useReplaceLeadContact();
  const [values, setValues] = useState(EMPTY);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open) setValues(EMPTY);
  }, [open]);

  const set = (key: keyof typeof EMPTY) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));
  const hasIdentity = Boolean(values.firstName.trim() || values.lastName.trim() || values.email.trim());
  const emailValid = isValidLeadContactEmail(values.email);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasIdentity || !emailValid) return;
    setIsSaving(true);
    try {
      await replaceLeadContact({ leadId: leadId as never, ...values });
      toast.success("Contact replaced", {
        description: "The previous contact was saved in the lead notes.",
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Contact not replaced", { description: readableErrorMessage(error, "Try again.") });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserRoundX className="h-5 w-5 text-primary" /> Contact left the organization
            </DialogTitle>
            <DialogDescription>
              {previousContact
                ? `${previousContact} will be recorded in the lead notes as the previous contact.`
                : "The previous contact will be recorded in the lead notes."}{" "}
              Enter the new contact person.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-left-first">First name</Label>
              <Input id="contact-left-first" value={values.firstName} onChange={set("firstName")} maxLength={100} disabled={isSaving} autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-left-last">Last name</Label>
              <Input id="contact-left-last" value={values.lastName} onChange={set("lastName")} maxLength={100} disabled={isSaving} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="contact-left-email">Email</Label>
              <Input id="contact-left-email" type="email" value={values.email} onChange={set("email")} maxLength={254} disabled={isSaving} />
              {!emailValid ? <p className="text-xs text-destructive">Enter a valid email address.</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-left-phone">Phone</Label>
              <Input id="contact-left-phone" value={values.phone} onChange={set("phone")} maxLength={50} disabled={isSaving} placeholder="Keep current if blank" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-left-mobile">Mobile</Label>
              <Input id="contact-left-mobile" value={values.mobile} onChange={set("mobile")} maxLength={50} disabled={isSaving} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="contact-left-title">Title / role</Label>
              <Input id="contact-left-title" value={values.title} onChange={set("title")} maxLength={100} disabled={isSaving} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={!hasIdentity || !emailValid || isSaving}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Replace contact
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
