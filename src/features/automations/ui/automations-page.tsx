import { useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  AlertTriangle,
  History,
  ListTree,
  LoaderCircle,
  MessageCircle,
  MessagesSquare,
  Pause,
  Pencil,
  Play,
  Send,
  Trash2,
  Undo2,
  UserPlus,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  AUTOMATION_TEMPLATE_INFO,
  type AutomationTemplate,
} from "../../../../convex/automations.lib";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";
import { cn } from "@/lib/utils";
import { AutomationBuilder } from "./automation-builder";

export type AutomationRow = FunctionReturnType<
  typeof api.automations.getAutomationsOverview
>["automations"][number];

const STATUS: Record<AutomationRow["status"], { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-muted text-muted-foreground" },
  pending_approval: { label: "Waiting for approval", className: "bg-amber-100 text-amber-800" },
  active: { label: "On", className: "bg-emerald-100 text-emerald-800" },
  paused: { label: "Paused", className: "bg-slate-100 text-slate-700" },
};

const TEMPLATE_ICONS: Record<AutomationTemplate, typeof MessageCircle> = {
  comment_reply: MessagesSquare,
  dm_auto_reply: MessageCircle,
  lead_capture: UserPlus,
  custom_workflow: ListTree,
};

export function AutomationsPage() {
  const { can, isLoading } = useSession();
  const allowed = can("automations", "view");
  const overview = useQuery(api.automations.getAutomationsOverview, allowed ? {} : "skip");
  const [builder, setBuilder] = useState<{
    template: AutomationTemplate;
    editing: AutomationRow | null;
  } | null>(null);
  const [runsFor, setRunsFor] = useState<AutomationRow | null>(null);

  if (!allowed && !isLoading) return <NoAccess moduleName="Automations" />;
  const pending = (overview?.automations ?? []).filter((a) => a.status === "pending_approval");
  const others = (overview?.automations ?? []).filter(
    (a) => !(overview?.canApprove && a.status === "pending_approval"),
  );

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1300px] space-y-5 px-4 py-6 md:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Workflow className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Automations</h1>
            <p className="text-sm text-muted-foreground">
              Automatic replies to comments and messages, and chats that capture leads. Anyone can
              build one;{" "}
              {overview?.canApprove
                ? "you can switch them on."
                : "an admin or sales manager switches it on."}
            </p>
          </div>
        </div>

        {overview && !overview.zernioConfigured ? (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Zernio isn't set up</AlertTitle>
            <AlertDescription>
              An administrator needs to add the ZERNIO_API_KEY on the server.
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" data-assistant-target="automations-new">
          {(Object.keys(AUTOMATION_TEMPLATE_INFO) as AutomationTemplate[]).map((template) => {
            const Icon = TEMPLATE_ICONS[template];
            return (
              <button
                key={template}
                type="button"
                onClick={() => setBuilder({ template, editing: null })}
                className="rounded-xl border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5"
              >
                <Icon className="mb-2 h-5 w-5 text-primary" />
                <div className="font-medium">{AUTOMATION_TEMPLATE_INFO[template].title}</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {AUTOMATION_TEMPLATE_INFO[template].description}
                </p>
              </button>
            );
          })}
        </div>

        {overview?.canApprove && pending.length ? (
          <Card className="border-amber-300">
            <CardHeader>
              <CardTitle className="text-base">
                Waiting for your approval ({pending.length})
              </CardTitle>
              <CardDescription>
                Check the messages, then switch them on or send them back with a note.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {pending.map((automation) => (
                <AutomationCard
                  key={automation._id}
                  automation={automation}
                  onEdit={() => setBuilder({ template: automation.template, editing: automation })}
                  onRuns={() => setRunsFor(automation)}
                />
              ))}
            </CardContent>
          </Card>
        ) : null}

        <div className="space-y-3">
          <h2 className="text-sm font-semibold">
            {overview?.canApprove ? "All automations" : "Your automations"}
          </h2>
          {overview === undefined ? (
            <p className="text-sm text-muted-foreground">
              <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" /> Loading…
            </p>
          ) : others.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No automations yet. Pick one of the options above to start.
              </CardContent>
            </Card>
          ) : (
            others.map((automation) => (
              <AutomationCard
                key={automation._id}
                automation={automation}
                onEdit={() => setBuilder({ template: automation.template, editing: automation })}
                onRuns={() => setRunsFor(automation)}
              />
            ))
          )}
        </div>
      </div>
      <AutomationBuilder
        open={builder !== null}
        template={builder?.template ?? "dm_auto_reply"}
        editing={builder?.editing ?? null}
        onClose={() => setBuilder(null)}
      />
      {runsFor ? <RunsDialog automation={runsFor} onClose={() => setRunsFor(null)} /> : null}
    </AppShell>
  );
}

function AutomationCard({
  automation,
  onEdit,
  onRuns,
}: {
  automation: AutomationRow;
  onEdit: () => void;
  onRuns: () => void;
}) {
  const activate = useAction(api.automationActions.activateAutomation);
  const pause = useAction(api.automationActions.pauseAutomation);
  const remove = useAction(api.automationActions.deleteAutomation);
  const submit = useMutation(api.automations.submitForApproval);
  const sendBack = useMutation(api.automations.sendBackToDraft);
  const [busy, setBusy] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const id = automation._id as Id<"crm_automations">;
  const Icon = TEMPLATE_ICONS[automation.template];
  const run = async (work: () => Promise<unknown>, success: string, failure: string) => {
    setBusy(true);
    try {
      await work();
      toast.success(success);
    } catch (error) {
      toast.error(readableErrorMessage(error, failure));
    } finally {
      setBusy(false);
    }
  };
  const c = automation.config;
  const summary =
    automation.template === "comment_reply"
      ? `${c.keywords?.length ? `Comments with "${c.keywords.join('", "')}"` : "Every comment"} on ${c.postLabel ? `"${c.postLabel}"` : "all posts"}`
      : `${c.triggerMatch && c.triggerMatch !== "any" && c.triggerKeywords?.length ? `Messages with "${c.triggerKeywords.join('", "')}"` : "Every message"}${c.onlyFirstMessage ? " (first message only)" : ""}${automation.template === "custom_workflow" ? ` · ${c.steps?.length ?? 0} steps` : ""}`;

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 gap-3">
            <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="font-medium">{automation.name}</div>
              <div className="text-xs text-muted-foreground">
                {AUTOMATION_TEMPLATE_INFO[automation.template].title} · {automation.accountLabel} ·
                by {automation.ownerName}
              </div>
              <div className="mt-1 text-xs">{summary}</div>
              {automation.template === "lead_capture" ||
              (automation.template === "custom_workflow" &&
                c.steps?.some((s) => s.type === "save_lead")) ? (
                <div className="mt-1 text-xs text-muted-foreground">
                  {automation.leadsCaptured} lead{automation.leadsCaptured === 1 ? "" : "s"}{" "}
                  captured
                </div>
              ) : null}
            </div>
          </div>
          <Badge className={cn("pointer-events-none", STATUS[automation.status].className)}>
            {STATUS[automation.status].label}
          </Badge>
        </div>
        {automation.reviewNote ? (
          <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">
            Reviewer note: {automation.reviewNote}
          </p>
        ) : null}
        {automation.lastError ? (
          <p className="text-xs text-destructive">{automation.lastError}</p>
        ) : null}
        {automation.approvedByName && automation.status === "active" ? (
          <p className="text-xs text-muted-foreground">
            Switched on by {automation.approvedByName}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-1">
          {automation.canEdit ? (
            <Button size="sm" variant="ghost" onClick={onEdit}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
            </Button>
          ) : null}
          {automation.canSubmit ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(
                  () => submit({ automationId: id }),
                  "Sent for approval.",
                  "Couldn't send it for approval.",
                )
              }
            >
              <Send className="mr-1 h-3.5 w-3.5" /> Send for approval
            </Button>
          ) : null}
          {automation.canActivate ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(
                  () => activate({ automationId: id }),
                  "Switched on. It's replying now.",
                  "Couldn't switch it on.",
                )
              }
            >
              <Play className="mr-1 h-3.5 w-3.5" /> Switch on
            </Button>
          ) : null}
          {automation.canActivate && automation.status === "pending_approval" ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setNoteOpen(true)}>
              <Undo2 className="mr-1 h-3.5 w-3.5" /> Send back
            </Button>
          ) : null}
          {automation.canPause ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(() => pause({ automationId: id }), "Paused.", "Couldn't pause it.")
              }
            >
              <Pause className="mr-1 h-3.5 w-3.5" /> Pause
            </Button>
          ) : null}
          {automation.status === "active" || automation.status === "paused" ? (
            <Button size="sm" variant="ghost" onClick={onRuns}>
              <History className="mr-1 h-3.5 w-3.5" /> Activity
            </Button>
          ) : null}
          {automation.canDelete ? (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              disabled={busy}
              onClick={() =>
                void run(() => remove({ automationId: id }), "Deleted.", "Couldn't delete it.")
              }
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
            </Button>
          ) : null}
        </div>
      </CardContent>
      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send back to {automation.ownerName}</DialogTitle>
          </DialogHeader>
          <Textarea
            rows={3}
            placeholder="What should they change?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoteOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                void run(
                  async () => {
                    await sendBack({ automationId: id, note });
                    setNoteOpen(false);
                    setNote("");
                  },
                  "Sent back to draft.",
                  "Couldn't send it back.",
                )
              }
            >
              Send back
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RunsDialog({ automation, onClose }: { automation: AutomationRow; onClose: () => void }) {
  const listRuns = useAction(api.automationActions.listRuns);
  const [rows, setRows] = useState<Array<{
    id: string;
    status: string;
    at: string;
    contact: string;
    detail: string;
  }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    listRuns({ automationId: automation._id as Id<"crm_automations"> })
      .then(setRows)
      .catch((e) => setError(readableErrorMessage(e, "Couldn't load the activity.")));
  }, [automation._id, listRuns]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Recent activity: {automation.name}</DialogTitle>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : rows === null ? (
          <p className="text-sm text-muted-foreground">
            <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" /> Loading…
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing has triggered it yet.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto rounded-md border">
            {rows.map((row) => (
              <li key={row.id} className="px-3 py-2 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="truncate">{row.contact || "Contact"}</span>
                  <Badge variant="outline" className="capitalize">
                    {row.status}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {row.at ? new Date(row.at).toLocaleString("en-ZA") : ""}
                  {row.detail ? ` · ${row.detail}` : ""}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
