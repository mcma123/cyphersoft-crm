import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RecordTagSelect } from "@/features/dropdown-options/ui/record-tag-select";

export type LeadFollowUpTaskValues = { title: string; dueDate: string; priority: string; tag: string };
export type LeadBulkMode = "fields" | "followUp";

const PRIORITIES = ["Low", "Medium", "High", "Urgent"] as const;

function tomorrow() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** "Update fields" | "Create follow-up task" switch shown at the top of both bulk dialogs. */
export function LeadBulkModeSwitch({
  mode,
  onModeChange,
  disabled,
}: {
  mode: LeadBulkMode;
  onModeChange: (mode: LeadBulkMode) => void;
  disabled?: boolean;
}) {
  return (
    <Tabs value={mode} onValueChange={(value) => onModeChange(value as LeadBulkMode)}>
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="fields" disabled={disabled}>
          Update fields
        </TabsTrigger>
        <TabsTrigger value="followUp" disabled={disabled}>
          Create follow-up task
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

/**
 * Bulk update > Create follow-up task: one Follow-up task per selected lead with the same name,
 * due date, and priority. Enter submits, so batches for one day after another are quick.
 */
export function LeadBulkFollowUpDialog({
  open,
  onOpenChange,
  selectedCount,
  modeSwitch,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCount: number;
  modeSwitch: ReactNode;
  onCreate: (values: LeadFollowUpTaskValues) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState(tomorrow);
  const [priority, setPriority] = useState("Medium");
  // Kept between batches with the name, so a week of follow-ups can share one tag.
  const [tag, setTag] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  // Keep the name and priority between batches; only reset the busy state on open.
  useEffect(() => {
    if (open) setIsCreating(false);
  }, [open]);

  const label = selectedCount === 1 ? "lead" : "leads";

  return (
    <Dialog open={open} onOpenChange={(next) => !isCreating && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk update</DialogTitle>
          <DialogDescription>
            Create one Follow-up task for each of the {selectedCount.toLocaleString()} selected {label}, assigned
            to you. Leads that already have an open follow-up are skipped.
          </DialogDescription>
        </DialogHeader>
        {modeSwitch}
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!dueDate || selectedCount === 0 || isCreating) return;
            setIsCreating(true);
            try {
              await onCreate({ title: title.trim(), dueDate, priority, tag: tag.trim() });
              onOpenChange(false);
            } catch {
              // The caller shows the error; keep the dialog open to retry.
            } finally {
              setIsCreating(false);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="lead-follow-up-title">Task name</Label>
            <Input
              id="lead-follow-up-title"
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Leave blank for 'Follow up with <lead name>'"
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="lead-follow-up-tag">Tag (optional)</Label>
            <RecordTagSelect id="lead-follow-up-tag" value={tag} onChange={setTag} disabled={isCreating} />
            <p className="text-xs text-muted-foreground">
              Pick a tag or type a new one. Every task in this batch gets it, so you can find these leads with the
              Leads Tag filter and the tasks with the Tasks Tag filter. The leads&apos; own tag is not changed.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="lead-follow-up-due">Due date</Label>
              <Input
                id="lead-follow-up-due"
                type="date"
                required
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-follow-up-priority">Priority</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger id="lead-follow-up-priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={isCreating} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!dueDate || selectedCount === 0 || isCreating} className="gap-1.5">
              {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Create {selectedCount.toLocaleString()} follow-up task{selectedCount === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
