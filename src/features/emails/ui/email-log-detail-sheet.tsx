import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmailLogRecordLinkView, EmailStatusBadge, formatEmailDateTime } from "./email-log-cells";
import type { EmailLogRow } from "./use-email-reports";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children ?? "—"}</dd>
    </div>
  );
}

/** Every stored field of one logged email, including the raw provider error. */
export function EmailLogDetailSheet({ row, onOpenChange }: { row: EmailLogRow | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={row !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {row ? (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                {row.kindLabel}
                <EmailStatusBadge status={row.status} />
              </SheetTitle>
              <SheetDescription>{formatEmailDateTime(row.attemptedAt)}</SheetDescription>
            </SheetHeader>
            <dl className="mt-6 grid gap-4">
              <Field label="Subject">{row.subject}</Field>
              <Field label="Recipient">
                {row.recipientName ? (
                  <>
                    {row.recipientName}
                    <br />
                  </>
                ) : null}
                <span className="text-muted-foreground">{row.recipientEmail}</span>
              </Field>
              <Field label="Sender">
                {row.senderName}
                <br />
                <span className="text-muted-foreground">{row.senderEmail}</span>
              </Field>
              <Field label="Linked record">
                {row.targetLabel || row.targetId ? (
                  <EmailLogRecordLinkView row={row} />
                ) : null}
              </Field>
              {row.status === "failed" ? (
                <div className="grid gap-4 rounded-md border border-destructive/30 bg-destructive/5 p-3">
                  <Field label="Failure reason">{row.errorLabel}</Field>
                  <Field label="Error message">
                    {row.errorMessage ? <span className="whitespace-pre-wrap font-mono text-xs">{row.errorMessage}</span> : null}
                  </Field>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Error code">{row.errorCode ? <code className="text-xs">{row.errorCode}</code> : null}</Field>
                    <Field label="HTTP status">{row.errorStatus ?? null}</Field>
                  </div>
                </div>
              ) : null}
              <Field label="Provider email ID">
                {row.providerEmailId ? <code className="break-all text-xs">{row.providerEmailId}</code> : null}
              </Field>
              <Field label="Workspace day">{row.dayKey}</Field>
            </dl>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
