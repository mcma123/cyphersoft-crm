import { useEffect, useState, type FormEvent } from "react";
import { Loader2, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { readableErrorMessage, showArchiveErrorToast } from "@/lib/archive-error-toast";

export type LeftOrganizationContact = {
  id: string;
  fullName: string;
  email: string | null;
  organizationName: string | null;
  accountId: string | null;
};

type LeftOrganizationInput = {
  contactId: string;
  archiveContact: boolean;
  replacement?: { fullName: string; email?: string; phone?: string; title?: string };
  updateLinkedLeads: boolean;
};

// "Contact left the organization": archive or unlink the person, optionally add their replacement at the
// same organization and move matching Leads (same email at that organization) over to the new person.
export function ContactLeftOrganizationDialog({
  contact,
  onClose,
  onSubmit,
}: {
  contact: LeftOrganizationContact | null;
  onClose: () => void;
  onSubmit: (
    input: LeftOrganizationInput,
  ) => Promise<{ archived: boolean; replacementContactId: string | null; leadsUpdated: number }>;
}) {
  const [archiveContact, setArchiveContact] = useState(true);
  const [addReplacement, setAddReplacement] = useState(true);
  const [updateLinkedLeads, setUpdateLinkedLeads] = useState(true);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [title, setTitle] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const canUnlink = Boolean(contact?.accountId);

  useEffect(() => {
    if (!contact) return;
    setArchiveContact(true);
    setAddReplacement(true);
    setUpdateLinkedLeads(Boolean(contact.email));
    setFullName("");
    setEmail("");
    setPhone("");
    setTitle("");
    setIsSaving(false);
  }, [contact]);

  const leadsNeedEmail = addReplacement && updateLinkedLeads && !email.trim();
  const canSubmit = Boolean(contact) && !isSaving && (!addReplacement || fullName.trim()) && !leadsNeedEmail;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!contact || !canSubmit) return;
    setIsSaving(true);
    try {
      const result = await onSubmit({
        contactId: contact.id,
        archiveContact,
        replacement: addReplacement
          ? { fullName: fullName.trim(), email: email.trim() || undefined, phone: phone.trim() || undefined, title: title.trim() || undefined }
          : undefined,
        updateLinkedLeads: addReplacement && updateLinkedLeads,
      });
      const parts = [
        `${contact.fullName} ${result.archived ? "archived" : "unlinked from the organization"}`,
        result.replacementContactId ? `${fullName.trim()} added` : null,
        result.leadsUpdated ? `${result.leadsUpdated} lead${result.leadsUpdated === 1 ? "" : "s"} updated` : null,
      ].filter(Boolean);
      toast.success("Contact change saved", { description: `${parts.join(", ")}.` });
      onClose();
    } catch (error) {
      if (archiveContact && /belongs? to someone else/.test(readableErrorMessage(error, ""))) {
        showArchiveErrorToast(error, { archived: true, fallback: "The contact could not be archived." });
      } else {
        toast.error("Contact change not saved", { description: readableErrorMessage(error, "Try again.") });
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(contact)} onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserMinus className="h-4 w-4" /> Contact left the organization
            </DialogTitle>
            <DialogDescription>
              {contact
                ? `${contact.fullName} no longer works at ${contact.organizationName ?? "this organization"}.`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={archiveContact}
              onCheckedChange={(checked) => setArchiveContact(checked === true || !canUnlink)}
              disabled={isSaving || !canUnlink}
            />
            <span>
              Archive {contact?.fullName ?? "the contact"}
              <span className="block text-xs text-muted-foreground">
                {canUnlink
                  ? "Untick to keep the contact on their account and only remove the organization link."
                  : "This contact is only linked to the organization, so it will be archived."}
              </span>
            </span>
          </label>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={addReplacement}
              onCheckedChange={(checked) => setAddReplacement(checked === true)}
              disabled={isSaving}
            />
            Add the replacement contact at the same organization
          </label>

          {addReplacement ? (
            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="replacement-name">Full name</Label>
                <Input id="replacement-name" value={fullName} onChange={(event) => setFullName(event.target.value)} disabled={isSaving} required />
              </div>
              <div className="space-y-1">
                <Label htmlFor="replacement-email">Email</Label>
                <Input id="replacement-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} disabled={isSaving} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="replacement-phone">Phone</Label>
                <Input id="replacement-phone" value={phone} onChange={(event) => setPhone(event.target.value)} disabled={isSaving} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="replacement-title">Job title</Label>
                <Input id="replacement-title" value={title} onChange={(event) => setTitle(event.target.value)} disabled={isSaving} />
              </div>
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <Checkbox
                  checked={updateLinkedLeads}
                  onCheckedChange={(checked) => setUpdateLinkedLeads(checked === true)}
                  disabled={isSaving || !contact?.email}
                />
                <span>
                  Update leads at this organization that use {contact?.email ?? "the old email"}
                  <span className="block text-xs text-muted-foreground">
                    Their contact person, email, and phone change to the replacement, with a note on each lead.
                  </span>
                </span>
              </label>
              {leadsNeedEmail ? (
                <p className="text-xs text-destructive sm:col-span-2">
                  Enter the replacement email to update the leads.
                </p>
              ) : null}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save change
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
