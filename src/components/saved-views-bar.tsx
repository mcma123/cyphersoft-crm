import { useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  FolderOpen,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Save,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SavedViewConfiguration } from "../../convex/savedViews.lib";
import type { SavedViewItem, SavedViewsWorkspace } from "@/hooks/use-saved-views-workspace";

type SavedView = SavedViewItem<SavedViewConfiguration>;

export type SavedViewsBarProps<TConfig extends SavedViewConfiguration> = {
  workspace: SavedViewsWorkspace<TConfig>;
  /** e.g. { singular: "task", plural: "tasks" } — used in labels and messages. */
  noun: { singular: string; plural: string };
  totalCount: number | undefined;
  viewCounts: Record<string, number | undefined>;
};

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

type NameDialogState =
  | { kind: "new" }
  | { kind: "save-as" }
  // Save as new view from a saved view: the view plus its unsaved changes become a new view.
  | { kind: "save-as-new"; from: SavedView }
  | { kind: "rename"; view: SavedView }
  | null;

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message.replace(/^Uncaught ConvexError:\s*/, "")
    : "Try again.";
}

function CountedViewName({ name, count }: { name: string; count: number | undefined }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      <span className="truncate">{name}</span>
      <span className="shrink-0 tabular-nums">({count?.toLocaleString() ?? "…"})</span>
    </span>
  );
}

// Shared private saved-views tab bar (generalized from the Leads views bar).
export function SavedViewsBar<TConfig extends SavedViewConfiguration>({
  workspace,
  noun,
  totalCount,
  viewCounts,
}: SavedViewsBarProps<TConfig>) {
  const label = capitalize(noun.singular);
  const [nameDialog, setNameDialog] = useState<NameDialogState>(null);
  const [name, setName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [viewToDelete, setViewToDelete] = useState<SavedView | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const openViews = workspace.savedViews.filter((view) => view.isOpen);
  const closedViews = workspace.savedViews.filter((view) => !view.isOpen);

  const openNameDialog = (state: Exclude<NameDialogState, null>) => {
    setName(
      state.kind === "rename" ? state.view.name : state.kind === "save-as-new" ? `${state.from.name} copy` : "",
    );
    setNameDialog(state);
  };

  const [isSaving, setIsSaving] = useState(false);
  const saveActive = async () => {
    try {
      setIsSaving(true);
      await workspace.saveActiveView();
      toast.success(`${label} view saved`);
    } catch (error) {
      toast.error(`Could not save ${noun.singular} view`, { description: errorMessage(error) });
    } finally {
      setIsSaving(false);
    }
  };

  const submitName = async () => {
    if (!nameDialog || !name.trim()) return;
    try {
      setIsSubmitting(true);
      if (nameDialog.kind === "rename") {
        await workspace.renameView(nameDialog.view.id, name);
        toast.success(`${label} view renamed`);
      } else if (nameDialog.kind === "save-as-new") {
        await workspace.saveActiveViewAsNew(name);
        toast.success(`New ${noun.singular} view saved`, {
          description: `"${nameDialog.from.name}" was not changed.`,
        });
      } else {
        await workspace.createView(
          name,
          nameDialog.kind === "save-as" ? workspace.activeConfiguration : undefined,
        );
        toast.success(nameDialog.kind === "save-as" ? `${label} view saved` : `${label} view created`);
      }
      setNameDialog(null);
    } catch (error) {
      toast.error(`Could not save ${noun.singular} view`, { description: errorMessage(error) });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="flex min-w-0 items-center gap-2 border-b border-border"
        data-testid={`${noun.singular}-views-bar`}
      >
        <div className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => workspace.activateView(null)}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm transition ${
              workspace.activeViewId === null
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <CountedViewName name={`All ${capitalize(noun.plural)}`} count={totalCount} />
          </button>
          {openViews.map((view) => {
            const active = workspace.activeViewId === view.id;
            return (
              <div
                key={view.id}
                className={`flex shrink-0 items-center border-b-2 transition ${
                  active
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground"
                }`}
              >
                <button
                  type="button"
                  onClick={() => workspace.activateView(view.id)}
                  className={`flex min-w-0 max-w-48 items-center py-2 pl-3 text-sm hover:text-foreground ${active ? "font-medium" : ""}`}
                  title={`${view.name} (${viewCounts[view.id]?.toLocaleString() ?? "loading"})`}
                >
                  <CountedViewName name={view.name} count={viewCounts[view.id]} />
                  {workspace.dirtyViewIds.has(view.id) ? (
                    <span
                      className="ml-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                      aria-label="Unsaved changes"
                      title="Unsaved changes"
                    />
                  ) : null}
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-sm"
                      aria-label={`Manage ${view.name} view`}
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onClick={() => openNameDialog({ kind: "rename", view })}>
                      <Pencil className="mr-2 h-4 w-4" /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={async () => {
                        try {
                          await workspace.closeView(view.id);
                        } catch (error) {
                          toast.error(`Could not close ${noun.singular} view`, {
                            description: errorMessage(error),
                          });
                        }
                      }}
                    >
                      <X className="mr-2 h-4 w-4" /> Close tab
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onClick={() => setViewToDelete(view)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
          {workspace.isLoading ? (
            <span className="flex items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading views
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1 pb-1">
          {workspace.activeViewId === null ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5"
              onClick={() => openNameDialog({ kind: "save-as" })}
            >
              <Save className="h-3.5 w-3.5" /> Save as view
            </Button>
          ) : workspace.activeIsDirty ? (
            <>
              <span className="px-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                {workspace.activeSaveState === "error" ? "Not saved" : "Unsaved changes"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1.5"
                disabled={isSaving}
                onClick={workspace.discardActiveChanges}
              >
                <Undo2 className="h-3.5 w-3.5" /> Discard
              </Button>
              <Button type="button" size="sm" className="gap-1.5" disabled={isSaving} onClick={() => void saveActive()}>
                {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save
              </Button>
            </>
          ) : workspace.activeSaveState === "saved" ? (
            <span className="flex items-center gap-1 px-2 text-xs text-muted-foreground">
              <Check className="h-3 w-3" /> Saved
            </span>
          ) : null}

          {workspace.activeSavedView ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5"
              disabled={isSaving}
              onClick={() =>
                workspace.activeSavedView && openNameDialog({ kind: "save-as-new", from: workspace.activeSavedView })
              }
            >
              <Copy className="h-3.5 w-3.5" /> Save as new view
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => openNameDialog({ kind: "new" })}
          >
            <Plus className="h-3.5 w-3.5" /> New view
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="gap-1.5">
                <FolderOpen className="h-3.5 w-3.5" /> Views
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>Closed saved views</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {closedViews.length === 0 ? (
                <DropdownMenuItem disabled>No closed views</DropdownMenuItem>
              ) : (
                closedViews.map((view) => (
                  <DropdownMenuItem
                    key={view.id}
                    onClick={async () => {
                      try {
                        await workspace.reopenView(view.id);
                      } catch (error) {
                        toast.error(`Could not open ${noun.singular} view`, {
                          description: errorMessage(error),
                        });
                      }
                    }}
                  >
                    <FolderOpen className="mr-2 h-4 w-4" />
                    <span className="flex min-w-0 flex-1">
                      <CountedViewName name={view.name} count={viewCounts[view.id]} />
                    </span>
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Dialog open={nameDialog !== null} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {nameDialog?.kind === "rename"
                ? `Rename ${noun.singular} view`
                : nameDialog?.kind === "save-as"
                  ? "Save current workspace"
                  : nameDialog?.kind === "save-as-new"
                    ? "Save as new view"
                    : `Create ${noun.singular} view`}
            </DialogTitle>
            <DialogDescription>
              {nameDialog?.kind === "new"
                ? `The new view starts with all ${noun.plural} and no filters.`
                : nameDialog?.kind === "save-as-new"
                  ? `A new view with the filters, search, and columns you see now. "${nameDialog.from.name}" stays as it was saved.`
                  : "Use a clear name so you can quickly return to this worklist."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submitName();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="saved-view-name">View name</Label>
              <Input
                id="saved-view-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                autoFocus
                placeholder={`For example: My overdue ${noun.plural}`}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNameDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim() || isSubmitting}>
                {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {nameDialog?.kind === "rename" ? "Rename" : "Save view"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={viewToDelete !== null}
        onOpenChange={(open) => !open && setViewToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this {noun.singular} view?</AlertDialogTitle>
            <AlertDialogDescription>
              {viewToDelete
                ? `“${viewToDelete.name}” will be permanently removed. ${capitalize(noun.singular)} records are not deleted.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeleting}
              onClick={(event) => {
                event.preventDefault();
                if (!viewToDelete) return;
                setIsDeleting(true);
                void workspace
                  .deleteView(viewToDelete.id)
                  .then(() => {
                    toast.success(`${label} view deleted`);
                    setViewToDelete(null);
                  })
                  .catch((error) =>
                    toast.error(`Could not delete ${noun.singular} view`, { description: errorMessage(error) }),
                  )
                  .finally(() => setIsDeleting(false));
              }}
            >
              {isDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Delete view
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
