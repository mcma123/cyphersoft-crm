import { useCallback, useState, type ReactNode } from "react";
import { Mail } from "lucide-react";

import {
  BulkEmailComposer,
  type BulkEmailComposerStage,
  type BulkEmailPreview,
  type BulkEmailResult,
  type BulkEmailSendValues,
  type BulkEmailTemplateOption,
} from "@/components/bulk-email-composer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { EmailAttachment } from "@/hooks/use-email-attachments";

export type {
  BulkEmailPreview,
  BulkEmailResult,
  BulkEmailSendValues,
  BulkEmailTemplateOption,
} from "@/components/bulk-email-composer";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceNoun: string;
  preview: BulkEmailPreview | undefined;
  priceList: EmailAttachment | null;
  onUploadAttachment: (file: File) => Promise<EmailAttachment>;
  onDiscardAttachment: (attachmentId: string) => Promise<unknown>;
  onSend: (values: BulkEmailSendValues) => Promise<BulkEmailResult>;
  renderResultActions?: (result: BulkEmailResult, close: () => void) => ReactNode;
  templates?: BulkEmailTemplateOption[];
  selectedTemplateId?: string | null;
  onTemplateChange?: (templateId: string | null) => void;
  onSaveAsTemplate?: (draft: { subject: string; body: string; bodyDocument?: string }) => void;
  initialSubject?: string;
  initialMessage?: string;
  sendLabel?: string;
  /** Header text; defaults suit a bulk send to several records. */
  title?: string;
  description?: string;
  /** Extra fields under the recipients (e.g. CC). */
  extraFields?: ReactNode;
};

// Dialog wrapper around the shared composer. The composer lives inside DialogContent, so it remounts
// (fresh draft) on every open and discards unsent uploads when the dialog closes.
export function BulkEmailDialog({
  open,
  onOpenChange,
  title = "Email selected records",
  description = "Each recipient receives their own copy, sent from your personal address.",
  ...composer
}: Props) {
  const [stage, setStage] = useState<BulkEmailComposerStage>("compose");
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    // Each open starts on the compose step.
    setWasOpen(open);
    if (open) {
      setStage("compose");
      setBusy(false);
    }
  }

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  function requestClose(nextOpen: boolean) {
    if (nextOpen || busy) return;
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent className="max-h-[92vh] overflow-y-auto p-0 sm:max-w-[680px]">
        <div className="border-b bg-[linear-gradient(135deg,#fff1f2_0%,#ffffff_60%,#f8fafc_100%)] px-6 py-5">
          <DialogHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Mail className="h-5 w-5" />
            </div>
            <DialogTitle>{stage === "result" ? "Email results" : title}</DialogTitle>
            <DialogDescription>{stage === "result" ? "Delivery summary for this send." : description}</DialogDescription>
          </DialogHeader>
        </div>
        <BulkEmailComposer
          {...composer}
          layout="dialog"
          onDone={close}
          onCancel={() => requestClose(false)}
          onBusyChange={setBusy}
          onStageChange={setStage}
        />
      </DialogContent>
    </Dialog>
  );
}
