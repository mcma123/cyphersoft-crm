import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { EmailBodyEditor, EmailBodyPreview, type EmailBodyEditorHandle } from "@/components/email-body-editor";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";
import {
  MAX_TEMPLATE_BODY_LENGTH,
  MAX_TEMPLATE_NAME_LENGTH,
  MAX_TEMPLATE_SUBJECT_LENGTH,
  TEMPLATE_MERGE_FIELDS,
  previewEmailTemplate,
  validateEmailTemplate,
} from "../../../../convex/emailTemplates.lib";
import { useEmailTemplate, useEmailTemplates } from "./use-email-templates";

export type TemplateDraft = { name: string; subject: string; body: string; bodyDocument?: string };

const EMPTY_DRAFT: TemplateDraft = {
  name: "",
  subject: "",
  body: "Hi {{first_name}},\n\n\n\nKind regards\n{{sender_name}}",
};

type Field = "subject" | "body";

function Counter({ value, max }: { value: number; max: number }) {
  return (
    <span className={value > max ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
      {value.toLocaleString()} / {max.toLocaleString()}
    </span>
  );
}

/**
 * Create or edit an email template. Without `templateId` it creates a new template (also used for
 * "Save as template" from the Send page with `initial` prefilled); with it, it updates that template.
 */
export function TemplateEditorSheet({
  open,
  onOpenChange,
  initial,
  templateId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Partial<TemplateDraft>;
  templateId?: string;
  onSaved?: (templateId: string) => void;
}) {
  const { session } = useSession();
  const { createTemplate, updateTemplate } = useEmailTemplates({ enabled: false });
  const [draft, setDraft] = useState<TemplateDraft>(EMPTY_DRAFT);
  const [submitted, setSubmitted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastFocused, setLastFocused] = useState<Field>("body");
  const subjectInput = useRef<HTMLInputElement>(null);
  const bodyInput = useRef<EmailBodyEditorHandle>(null);

  // Editing without `initial` loads the stored template first.
  const loaded = useEmailTemplate(open && templateId && !initial ? templateId : null);
  const source = initial ?? loaded ?? undefined;
  const isLoadingTemplate = Boolean(open && templateId && !initial && loaded === undefined);

  useEffect(() => {
    if (!open) return;
    setDraft({
      name: source?.name ?? EMPTY_DRAFT.name,
      subject: source?.subject ?? EMPTY_DRAFT.subject,
      body: source?.body ?? (templateId ? "" : EMPTY_DRAFT.body),
      bodyDocument: source?.bodyDocument,
    });
    setSubmitted(false);
    setLastFocused("body");
    // Reset only when the sheet opens, targets a different template, or that template finishes loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, templateId, loaded?.id]);

  const validation = useMemo(() => validateEmailTemplate(draft), [draft]);
  const preview = useMemo(() => previewEmailTemplate(draft, session?.name ?? ""), [draft, session?.name]);
  const isEditing = Boolean(templateId);

  function insertField(token: string) {
    const field = lastFocused;
    if (field === "body") { bodyInput.current?.insertToken(token); return; }
    const input = subjectInput.current;
    const current = draft[field];
    const start = input?.selectionStart ?? current.length;
    const end = input?.selectionEnd ?? current.length;
    setDraft((value) => ({ ...value, [field]: `${current.slice(0, start)}${token}${current.slice(end)}` }));
    requestAnimationFrame(() => {
      if (!input) return;
      input.focus();
      input.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function save() {
    setSubmitted(true);
    if (!validation.ok) return;
    setIsSaving(true);
    try {
      const content = { name: validation.name, subject: validation.subject, body: validation.body, bodyDocument: draft.bodyDocument };
      const result = templateId
        ? await updateTemplate({ templateId, ...content })
        : await createTemplate(content);
      toast.success(isEditing ? "Template updated" : "Template saved", { description: content.name });
      onSaved?.(result.templateId);
      onOpenChange(false);
    } catch (error) {
      toast.error("Template not saved", { description: readableErrorMessage(error, "Failed to save the template.") });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle>{isEditing ? "Edit template" : "New template"}</SheetTitle>
          <SheetDescription>
            Merge fields are filled in for each recipient when the email is sent.
          </SheetDescription>
        </SheetHeader>

        <form
          className="flex flex-1 flex-col gap-4 px-6 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="template-name">Template name</Label>
              <Counter value={draft.name.trim().length} max={MAX_TEMPLATE_NAME_LENGTH} />
            </div>
            <Input
              id="template-name"
              value={draft.name}
              onChange={(event) => setDraft((value) => ({ ...value, name: event.target.value }))}
              placeholder="e.g. Term 1 follow-up"
              disabled={isSaving}
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="template-subject">Subject</Label>
              <Counter value={draft.subject.trim().length} max={MAX_TEMPLATE_SUBJECT_LENGTH} />
            </div>
            <Input
              id="template-subject"
              ref={subjectInput}
              value={draft.subject}
              onFocus={() => setLastFocused("subject")}
              onChange={(event) => setDraft((value) => ({ ...value, subject: event.target.value }))}
              placeholder="Subject line"
              disabled={isSaving}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="template-body">Message</Label>
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-muted-foreground">Insert into {lastFocused}:</span>
                {TEMPLATE_MERGE_FIELDS.map((variable) => (
                  <button
                    key={variable.token}
                    type="button"
                    className="rounded border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => insertField(variable.token)}
                    disabled={isSaving}
                    title={variable.token}
                  >
                    {variable.label}
                  </button>
                ))}
              </div>
            </div>
            <EmailBodyEditor
              id="template-body"
              ref={bodyInput}
              value={draft.body}
              onFocus={() => setLastFocused("body")}
              document={draft.bodyDocument}
              onChange={(body, bodyDocument) => setDraft(value => ({ ...value, body, bodyDocument }))}
              className="min-h-[220px] font-normal"
              disabled={isSaving}
            />
            <div className="flex justify-end">
              <Counter value={draft.body.trim().length} max={MAX_TEMPLATE_BODY_LENGTH} />
            </div>
          </div>

          {submitted && !validation.ok ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {validation.error}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <Label>Preview</Label>
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <p className="font-medium">{preview.subject || <span className="text-muted-foreground">No subject</span>}</p>
              <EmailBodyPreview text={preview.body} document={preview.bodyDocument} className="mt-2" />
            </div>
            <p className="text-xs text-muted-foreground">Shown with a sample recipient.</p>
          </div>

          <SheetFooter className="mt-auto gap-2 border-t pt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || isLoadingTemplate}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isEditing ? "Save changes" : "Save template"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
