import { useEffect, useState } from "react";
import { CheckCheck } from "lucide-react";

import { BulkEmailDialog, type BulkEmailResult } from "@/components/bulk-email-dialog";
import { Button } from "@/components/ui/button";
import { useBulkEmailTemplates } from "@/hooks/use-bulk-email-templates";
import { useEmailAttachments } from "@/hooks/use-email-attachments";
import { useTaskBulkEmailPreview } from "./use-tasks-page";

export function TaskBulkEmailDialog({
  open,
  taskIds,
  onOpenChange,
  onSend,
  onMarkDone,
}: {
  open: boolean;
  taskIds: string[];
  onOpenChange: (open: boolean) => void;
  onSend: (input: {
    requestKey: string;
    taskIds: string[];
    subject: string;
    message: string;
    messageDocument?: string;
    attachmentIds: string[];
    templateId?: string;
  }) => Promise<BulkEmailResult>;
  onMarkDone: (taskIds: string[]) => Promise<void>;
}) {
  // One key per dialog session: retrying after a partial failure re-sends only unsent recipients.
  const [requestKey, setRequestKey] = useState("");
  const [isMarking, setIsMarking] = useState(false);
  const preview = useTaskBulkEmailPreview(taskIds, open);
  const attachments = useEmailAttachments(open);
  const templates = useBulkEmailTemplates(open);

  useEffect(() => {
    if (open) setRequestKey(crypto.randomUUID());
  }, [open]);

  return (
    <BulkEmailDialog
      open={open}
      onOpenChange={onOpenChange}
      sourceNoun="task"
      preview={preview}
      priceList={attachments.priceList}
      onUploadAttachment={attachments.uploadAttachment}
      onDiscardAttachment={attachments.discardAttachment}
      templates={templates}
      onSend={(values) => onSend({ ...values, requestKey, taskIds })}
      renderResultActions={(result, close) =>
        result.sentSourceIds.length ? (
          <Button
            type="button"
            className="gap-1.5"
            disabled={isMarking}
            onClick={async () => {
              setIsMarking(true);
              try {
                await onMarkDone(result.sentSourceIds);
                close();
              } finally {
                setIsMarking(false);
              }
            }}
          >
            <CheckCheck className="h-4 w-4" />
            {isMarking
              ? "Updating…"
              : `Mark ${result.sentSourceIds.length} emailed task${
                  result.sentSourceIds.length === 1 ? "" : "s"
                } Done`}
          </Button>
        ) : null
      }
    />
  );
}
