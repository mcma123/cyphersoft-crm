import { useAction } from "convex/react";

import { RecordEmailDialog } from "@/features/emails/ui/record-email-dialog";
import { api } from "../../../../convex/_generated/api";

type LeadEmailTarget = {
  id: string;
  firstName: string;
  company: string;
  email: string;
};

// Lead drawer "Create an Email": the shared composer (templates, variables, attachments), sent
// through leadEmails.sendLeadEmail so the lead's email log, audit, and probability rules apply.
export function LeadEmailDialog({
  target,
  open,
  onOpenChange,
}: {
  target: LeadEmailTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sendLeadEmail = useAction(api.leadEmails.sendLeadEmail);
  return (
    <RecordEmailDialog
      open={open}
      onOpenChange={onOpenChange}
      recipient={{ email: target.email, name: target.firstName, company: target.company }}
      sourceNoun="lead"
      initialSubject={`Regarding ${target.company}`}
      onSend={(values) => sendLeadEmail({ leadId: target.id as never, ...values })}
    />
  );
}
