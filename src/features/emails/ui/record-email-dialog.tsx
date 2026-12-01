import { useState } from "react";
import { useQuery } from "convex/react";
import { toast } from "sonner";

import { BulkEmailDialog, type BulkEmailPreview, type BulkEmailResult } from "@/components/bulk-email-dialog";
import { useBulkEmailTemplates } from "@/hooks/use-bulk-email-templates";
import { useEmailAttachments } from "@/hooks/use-email-attachments";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { api } from "../../../../convex/_generated/api";
import { TeamCcSelect } from "./team-cc-select";
import { TemplateEditorSheet, type TemplateDraft } from "./template-editor-sheet";

export type RecordEmailValues = {
  subject: string;
  message: string;
  messageDocument?: string;
  attachmentIds?: never[];
  templateId?: never;
  /** Team members to copy (user ids; the server resolves their addresses). */
  ccUserIds?: never[];
};

export const RECORD_EMAIL_MESSAGE = "Hi {{first_name}},\n\n\n\nKind regards\n{{sender_name}}";

/**
 * "Create an Email" for one record (Lead, Deal, Contact, Organization drawers): the Emails > Send composer
 * (templates, variables, rich text, price list and attachments, Save as template) for one recipient.
 * Each module keeps its own send action, which fills in the variables on the server.
 */
export function RecordEmailDialog({
  open,
  onOpenChange,
  recipient,
  sourceNoun,
  initialSubject,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipient: { email: string; name: string; company: string };
  sourceNoun: string;
  initialSubject: string;
  onSend: (values: RecordEmailValues) => Promise<{ recipientEmail: string }>;
}) {
  const sender = useQuery(api.emailSenderSettings.getMyEmailSettings, open ? {} : "skip");
  const attachments = useEmailAttachments(open);
  const templates = useBulkEmailTemplates(open);
  const [saveDraft, setSaveDraft] = useState<TemplateDraft | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [ccUserIds, setCcUserIds] = useState<string[]>([]);

  const preview: BulkEmailPreview | undefined = sender
    ? {
        senderEmail: sender.configured ? sender.emailAddress : null,
        maxRecipients: 1,
        recipients: recipient.email
          ? [{ email: recipient.email, name: recipient.name, company: recipient.company, sourceCount: 1 }]
          : [],
        missing: recipient.email
          ? []
          : [{ sourceId: "record", sourceLabel: recipient.company || recipient.name, reason: "No email address" }],
        suppressed: [],
      }
    : undefined;

  return (
    <>
      <BulkEmailDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            setSelectedTemplateId(null);
            setCcUserIds([]);
          }
          onOpenChange(next);
        }}
        title="Create an Email"
        description={`Write to ${recipient.name || recipient.company}. Variables like {{first_name}} are filled in for them.`}
        sendLabel="Send Email"
        sourceNoun={sourceNoun}
        preview={preview}
        initialSubject={initialSubject}
        initialMessage={RECORD_EMAIL_MESSAGE}
        priceList={attachments.priceList}
        onUploadAttachment={attachments.uploadAttachment}
        onDiscardAttachment={attachments.discardAttachment}
        templates={templates}
        selectedTemplateId={selectedTemplateId}
        onTemplateChange={setSelectedTemplateId}
        onSaveAsTemplate={templates ? (draft) => setSaveDraft({ name: "", ...draft }) : undefined}
        extraFields={<TeamCcSelect value={ccUserIds} onChange={setCcUserIds} enabled={open} />}
        onSend={async (values): Promise<BulkEmailResult> => {
          try {
            const result = await onSend({
              subject: values.subject,
              message: values.message,
              messageDocument: values.messageDocument,
              attachmentIds: values.attachmentIds as never[],
              ...(values.templateId ? { templateId: values.templateId as never } : {}),
              ...(ccUserIds.length ? { ccUserIds: ccUserIds as never[] } : {}),
            });
            toast.success("Email sent", {
              description: `Your message was sent to ${result.recipientEmail}${
                ccUserIds.length ? ` (CC ${ccUserIds.length} team member${ccUserIds.length === 1 ? "" : "s"})` : ""
              }.`,
            });
            return {
              requestedCount: 1,
              excludedCount: 0,
              sentCount: 1,
              failedCount: 0,
              sentSourceIds: [],
              failures: [],
            };
          } catch (error) {
            toast.error("Email not sent", { description: readableErrorMessage(error, "Please try again.") });
            throw error;
          }
        }}
      />
      {templates && saveDraft ? (
        <TemplateEditorSheet
          open
          onOpenChange={(next) => {
            if (!next) setSaveDraft(null);
          }}
          initial={saveDraft}
          onSaved={(savedId) => {
            setSaveDraft(null);
            setSelectedTemplateId(savedId);
          }}
        />
      ) : null}
    </>
  );
}
