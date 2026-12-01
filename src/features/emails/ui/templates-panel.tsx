import { EmailBodyPreview } from "@/components/email-body-editor";
import { useMemo, useState } from "react";
import {
  Archive,
  Copy,
  FileText,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Send,
  Share2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { BulkConfirmDialog } from "@/components/bulk-confirm-dialog";
import { SortMenu } from "@/components/sort-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useStoredListSort } from "@/hooks/use-stored-list-sort";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";
import { sortRecords } from "../../../../convex/listSort.lib";
import type { EmailTemplateSummary } from "../../../../convex/emailTemplates.lib";
import {
  DEFAULT_TEMPLATE_SORT,
  TEMPLATE_SORT_OPTIONS,
  TEMPLATE_SORT_STORAGE_KEY,
  filterTemplates,
  templateSortAccessors,
  type TemplateScope,
} from "../application/template-sort";
import { TemplateEditorSheet } from "./template-editor-sheet";
import { useEmailTemplates } from "./use-email-templates";

function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

type EditorState = { open: boolean; template?: EmailTemplateSummary };

/** Email template library: browse, search, create, edit, duplicate, share, and archive templates. */
export function TemplatesPanel({ onUseTemplate }: { onUseTemplate?: (templateId: string) => void }) {
  const { can, isLoading: sessionLoading } = useSession();
  const canEdit = can("emails", "edit");
  const canView = can("emails", "view");
  const { isLoading, templates, duplicateTemplate, archiveTemplate, setTemplateShared } = useEmailTemplates({
    enabled: canEdit,
  });
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<TemplateScope>("all");
  const [sort, setSort] = useStoredListSort(TEMPLATE_SORT_STORAGE_KEY, TEMPLATE_SORT_OPTIONS, DEFAULT_TEMPLATE_SORT);
  const [editor, setEditor] = useState<EditorState>({ open: false });
  const [archiveTarget, setArchiveTarget] = useState<EmailTemplateSummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = useMemo(
    () => sortRecords(filterTemplates(templates, scope, search), sort, TEMPLATE_SORT_OPTIONS, templateSortAccessors),
    [templates, scope, search, sort],
  );

  if (sessionLoading) {
    return <Card className="p-6 text-sm text-muted-foreground">Loading templates...</Card>;
  }

  if (!canEdit) {
    return (
      <Card className="flex flex-col items-center gap-2 p-10 text-center">
        <Lock className="h-6 w-6 text-muted-foreground" />
        <p className="font-medium">Email templates are not available for your profile</p>
        <p className="max-w-md text-sm text-muted-foreground">
          {canView
            ? "Your profile can view the Emails module but cannot create or use templates. Ask a sales manager or admin if you need access."
            : "You do not have permission to use the Emails module."}
        </p>
      </Card>
    );
  }

  async function run(template: EmailTemplateSummary, action: () => Promise<unknown>, success: string, failure: string) {
    setBusyId(template.id);
    try {
      await action();
      toast.success(success, { description: template.name });
      return true;
    } catch (error) {
      toast.error(failure, { description: readableErrorMessage(error, failure) });
      return false;
    } finally {
      setBusyId(null);
    }
  }

  const hasTemplates = templates.length > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search templates"
            className="pl-8"
            aria-label="Search templates"
          />
        </div>
        <ToggleGroup
          type="single"
          value={scope}
          onValueChange={(value) => value && setScope(value as TemplateScope)}
          variant="outline"
          size="sm"
          aria-label="Filter templates"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="mine">Mine</ToggleGroupItem>
          <ToggleGroupItem value="shared">Shared</ToggleGroupItem>
        </ToggleGroup>
        <SortMenu options={TEMPLATE_SORT_OPTIONS} value={sort} onChange={setSort} />
        <Button size="sm" onClick={() => setEditor({ open: true })}>
          <Plus className="mr-1.5 h-4 w-4" />
          New template
        </Button>
      </div>

      {isLoading ? (
        <Card className="p-6 text-sm text-muted-foreground">Loading templates...</Card>
      ) : !hasTemplates ? (
        <Card className="flex flex-col items-center gap-3 p-10 text-center">
          <FileText className="h-8 w-8 text-muted-foreground" />
          <div>
            <p className="font-medium">No templates yet</p>
            <p className="text-sm text-muted-foreground">
              Save the emails you send often and reuse them in bulk emails.
            </p>
          </div>
          <Button size="sm" onClick={() => setEditor({ open: true })}>
            <Plus className="mr-1.5 h-4 w-4" />
            Create your first template
          </Button>
        </Card>
      ) : visible.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">No templates match your search or filter.</Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((template) => {
            const busy = busyId === template.id;
            return (
              <Card key={template.id} className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium" title={template.name}>
                      {template.name}
                    </p>
                    <p className="truncate text-sm text-muted-foreground" title={template.subject}>
                      {template.subject}
                    </p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={busy} aria-label={`Actions for ${template.name}`}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {onUseTemplate ? (
                        <DropdownMenuItem onSelect={() => onUseTemplate(template.id)}>
                          <Send className="mr-2 h-4 w-4" />
                          Use template
                        </DropdownMenuItem>
                      ) : null}
                      {template.canEdit ? (
                        <DropdownMenuItem onSelect={() => setEditor({ open: true, template })}>
                          <Pencil className="mr-2 h-4 w-4" />
                          Edit
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        onSelect={() =>
                          void run(
                            template,
                            () => duplicateTemplate({ templateId: template.id }),
                            "Template duplicated",
                            "Duplicate failed",
                          )
                        }
                      >
                        <Copy className="mr-2 h-4 w-4" />
                        Duplicate
                      </DropdownMenuItem>
                      {template.canShare ? (
                        <DropdownMenuItem
                          onSelect={() =>
                            void run(
                              template,
                              () => setTemplateShared({ templateId: template.id, shared: !template.shared }),
                              template.shared ? "Template unshared" : "Template shared with the team",
                              template.shared ? "Unshare failed" : "Share failed",
                            )
                          }
                        >
                          <Share2 className="mr-2 h-4 w-4" />
                          {template.shared ? "Unshare" : "Share with team"}
                        </DropdownMenuItem>
                      ) : null}
                      {template.canEdit ? (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive" onSelect={() => setArchiveTarget(template)}>
                            <Archive className="mr-2 h-4 w-4" />
                            Archive
                          </DropdownMenuItem>
                        </>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <EmailBodyPreview text={template.body} document={template.bodyDocument} className="max-h-32 overflow-hidden p-0" />

                <div className="mt-auto flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {template.shared ? (
                    <Badge variant="secondary" className="gap-1">
                      <Users className="h-3 w-3" />
                      Shared
                    </Badge>
                  ) : null}
                  {!template.isMine ? <span>by {template.ownerName}</span> : null}
                  <span>Updated {formatDate(template.updatedAt) ?? "-"}</span>
                  {template.lastUsedAt ? <span>· Used {formatDate(template.lastUsedAt)}</span> : null}
                </div>

                {onUseTemplate ? (
                  <Button size="sm" variant="outline" onClick={() => onUseTemplate(template.id)} disabled={busy}>
                    <Send className="mr-1.5 h-4 w-4" />
                    Use template
                  </Button>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      <TemplateEditorSheet
        open={editor.open}
        onOpenChange={(open) => setEditor((current) => (open ? current : { open: false }))}
        templateId={editor.template?.id}
        initial={
          editor.template
            ? { name: editor.template.name, subject: editor.template.subject, body: editor.template.body }
            : undefined
        }
      />

      <BulkConfirmDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
        title="Archive this template?"
        description={
          archiveTarget?.shared
            ? `"${archiveTarget.name}" is shared, so it will disappear for the whole team.`
            : `"${archiveTarget?.name ?? ""}" will be removed from your templates.`
        }
        confirmLabel="Archive"
        busyLabel="Archiving..."
        destructive
        busy={archiveTarget !== null && busyId === archiveTarget.id}
        onConfirm={async () => {
          if (!archiveTarget) return;
          const target = archiveTarget;
          const ok = await run(
            target,
            () => archiveTemplate({ templateId: target.id }),
            "Template archived",
            "Archive failed",
          );
          if (ok) setArchiveTarget(null);
        }}
      />
    </div>
  );
}
