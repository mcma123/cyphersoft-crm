import { useEffect, useState, type ReactNode } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ListPlus } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import type { BulkEmailModule } from "../../convex/bulkEmailModules.lib";
import {
  BulkEmailDialog,
  type BulkEmailPreview,
  type BulkEmailResult,
} from "@/components/bulk-email-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useBulkEmailTemplates } from "@/hooks/use-bulk-email-templates";
import { useEmailAttachments } from "@/hooks/use-email-attachments";
import { readableErrorMessage } from "@/lib/archive-error-toast";

function defaultDueDate(days = 3) {
  const due = new Date();
  due.setDate(due.getDate() + days);
  return `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`;
}

// Cross-module bulk email workflow: preview recipients, send through the shared engine, then offer
// follow-up tasks linked to each emailed record. Modules may add their own result actions.
export function RecordBulkEmailDialog({
  module,
  ids,
  noun,
  open,
  onOpenChange,
  renderExtraResultActions,
}: {
  module: BulkEmailModule;
  ids: string[];
  noun: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  renderExtraResultActions?: (result: BulkEmailResult, close: () => void) => ReactNode;
}) {
  const [requestKey, setRequestKey] = useState("");
  const preview = useQuery(
    api.bulkEmails.previewBulkEmail,
    open && ids.length ? { module, ids } : "skip",
  ) as BulkEmailPreview | undefined;
  const sendBulkEmail = useAction(api.bulkEmailActions.sendBulkEmail);
  const attachments = useEmailAttachments(open);
  const templates = useBulkEmailTemplates(open);

  useEffect(() => {
    if (open) setRequestKey(crypto.randomUUID());
  }, [open]);

  return (
    <BulkEmailDialog
      open={open}
      onOpenChange={onOpenChange}
      sourceNoun={noun}
      preview={preview}
      priceList={attachments.priceList}
      onUploadAttachment={attachments.uploadAttachment}
      onDiscardAttachment={attachments.discardAttachment}
      templates={templates}
      onSend={(values) =>
        sendBulkEmail({
          module,
          requestKey,
          ids,
          subject: values.subject,
          message: values.message,
          messageDocument: values.messageDocument,
          attachmentIds: values.attachmentIds as never,
          ...(values.templateId ? { templateId: values.templateId as never } : {}),
        }) as Promise<BulkEmailResult>
      }
      renderResultActions={(result, close) => (
        <div className="flex flex-wrap items-end gap-2">
          {renderExtraResultActions?.(result, close)}
          {result.sentCount > 0 && result.bulkEmailId ? (
            <FollowUpTasksAction bulkEmailId={result.bulkEmailId} sentCount={result.sentCount} onDone={close} />
          ) : null}
        </div>
      )}
    />
  );
}

export function FollowUpTasksAction({
  bulkEmailId,
  sentCount,
  onDone,
}: {
  bulkEmailId: string;
  sentCount: number;
  onDone: () => void;
}) {
  const createFollowUps = useMutation(api.bulkEmails.createBulkEmailFollowUpTasks);
  const [expanded, setExpanded] = useState(false);
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [isCreating, setIsCreating] = useState(false);

  if (!expanded) {
    return (
      <Button type="button" className="gap-1.5" onClick={() => setExpanded(true)}>
        <ListPlus className="h-4 w-4" />
        Create follow-up task{sentCount === 1 ? "" : "s"}
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor="bulk-follow-up-due" className="text-xs">
          Follow-up due
        </Label>
        <Input
          id="bulk-follow-up-due"
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
          className="h-9 w-40"
          disabled={isCreating}
        />
      </div>
      <Button
        type="button"
        disabled={!dueDate || isCreating}
        onClick={async () => {
          setIsCreating(true);
          try {
            const result = await createFollowUps({ bulkEmailId: bulkEmailId as never, dueDate });
            toast.success(
              result.alreadyCreated
                ? "Follow-up tasks were already created for this email"
                : `${result.created} follow-up task${result.created === 1 ? "" : "s"} created`,
            );
            onDone();
          } catch (error) {
            toast.error("Follow-up tasks not created", {
              description: readableErrorMessage(error, "Try again."),
            });
          } finally {
            setIsCreating(false);
          }
        }}
      >
        {isCreating ? "Creating..." : `Create ${sentCount} task${sentCount === 1 ? "" : "s"}`}
      </Button>
    </div>
  );
}
