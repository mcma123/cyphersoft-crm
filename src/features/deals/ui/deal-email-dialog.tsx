import { useAction } from "convex/react";

import { RecordEmailDialog } from "@/features/emails/ui/record-email-dialog";
import { api } from "../../../../convex/_generated/api";

// Deal drawer "Create an Email": the shared composer, sent through dealEmails.sendDealEmail.
export function DealEmailDialog({
  target,
  open,
  onOpenChange,
}: {
  target: { id: string; contactName: string; account: string; email: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sendDealEmail = useAction(api.dealEmails.sendDealEmail);
  return (
    <RecordEmailDialog
      open={open}
      onOpenChange={onOpenChange}
      recipient={{ email: target.email, name: target.contactName, company: target.account }}
      sourceNoun="deal"
      initialSubject={`Regarding ${target.account}`}
      onSend={(values) => sendDealEmail({ dealId: target.id as never, ...values })}
    />
  );
}
