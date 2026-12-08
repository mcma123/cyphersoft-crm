import { useState } from "react";
import { useQuery } from "convex/react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ListChecks,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  Unlink,
} from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  SENTIMENT_LABELS,
  SOURCE_LABELS,
  formatConversationDate,
  formatDurationShort,
  scoreTone,
} from "./conversation-format";
import { ConversationRecordPicker } from "./conversation-record-picker";
import { ConversationStatusBadge } from "./conversation-status-badge";
import { useConversationActions } from "./use-conversations";

export function ConversationDetailSheet({
  conversationId,
  onOpenChange,
}: {
  conversationId: Id<"crm_conversations"> | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={conversationId !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-[720px]">
        {conversationId ? <ConversationDetail conversationId={conversationId} onClose={() => onOpenChange(false)} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function ConversationDetail({ conversationId, onClose }: { conversationId: Id<"crm_conversations">; onClose: () => void }) {
  const data = useQuery(api.conversations.getConversation, { conversationId });
  const { linkTo, runAgain, deleteOne } = useConversationActions();
  const [showTranscript, setShowTranscript] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (data === undefined) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" /> Loading conversation...
      </div>
    );
  }
  if (data === null) {
    return <div className="p-6 text-sm text-muted-foreground">This conversation no longer exists.</div>;
  }
  const { conversation, segments, truncated, canManage, canDelete } = data;
  const busy = conversation.status === "pending" || conversation.status === "processing";
  const scorecard = conversation.scorecard;

  return (
    <div className="space-y-6">
      <SheetHeader className="space-y-2 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{SOURCE_LABELS[conversation.source]}</Badge>
          <ConversationStatusBadge status={conversation.status} />
          {conversation.sentiment ? (
            <Badge variant="outline">Customer: {SENTIMENT_LABELS[conversation.sentiment]}</Badge>
          ) : null}
        </div>
        <SheetTitle className="text-xl">{conversation.title}</SheetTitle>
        <SheetDescription>
          {formatConversationDate(conversation.startedAt)}
          {conversation.durationSec ? ` · ${formatDurationShort(conversation.durationSec)}` : ""} · recorded by{" "}
          {conversation.ownerName}
        </SheetDescription>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {conversation.shareUrl || conversation.meetingUrl ? (
            <Button asChild variant="outline" size="sm">
              <a href={conversation.shareUrl ?? conversation.meetingUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1.5 h-4 w-4" /> Open recording
              </a>
            </Button>
          ) : null}
          {canManage ? (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void runAgain(conversation._id)}>
              <RefreshCw className="mr-1.5 h-4 w-4" /> Summarise again
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Delete
            </Button>
          ) : null}
        </div>
      </SheetHeader>

      <section className="rounded-lg border p-4">
        <div className="mb-2 text-sm font-medium">Linked to</div>
        <div className="flex flex-wrap items-center gap-2">
          {conversation.linkedLabel ? (
            <Badge variant="outline" className="text-sm">
              {conversation.leadId ? "Lead" : "Contact"}: {conversation.linkedLabel}
            </Badge>
          ) : (
            <span className="text-sm text-muted-foreground">
              Not linked. No guest's email matched a lead or contact.
            </span>
          )}
          {canManage ? (
            <>
              <ConversationRecordPicker
                label={conversation.linkedLabel ? "Change" : "Link to a lead or contact"}
                onSelect={(record) => void linkTo(conversation._id, record)}
              />
              {conversation.linkedLabel ? (
                <Button variant="ghost" size="sm" onClick={() => void linkTo(conversation._id, null)}>
                  <Unlink className="mr-1.5 h-4 w-4" /> Unlink
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
        {conversation.participants.length ? (
          <div className="mt-3 text-xs text-muted-foreground">
            Invited:{" "}
            {conversation.participants
              .map((p) => `${p.name ?? p.email ?? "Guest"}${p.isExternal ? " (external)" : ""}`)
              .join(", ")}
          </div>
        ) : null}
      </section>

      {busy ? (
        <Alert>
          <LoaderCircle className="h-4 w-4 animate-spin" />
          <AlertTitle>Writing the summary</AlertTitle>
          <AlertDescription>The AI summary and playbook score usually take under a minute.</AlertDescription>
        </Alert>
      ) : null}
      {conversation.status === "failed" ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>The summary failed</AlertTitle>
          <AlertDescription>{conversation.errorMessage ?? "Try summarising it again."}</AlertDescription>
        </Alert>
      ) : null}

      {conversation.summary ? (
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 font-semibold">
            <Sparkles className="h-4 w-4 text-primary" /> Summary
          </h3>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{conversation.summary}</p>
          {conversation.keyPoints?.length ? (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {conversation.keyPoints.map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
          ) : null}
          {conversation.nextSteps ? (
            <div className="rounded-md bg-muted/60 p-3 text-sm">
              <span className="font-medium">Next step: </span>
              {conversation.nextSteps}
            </div>
          ) : null}
        </section>
      ) : conversation.providerSummary ? (
        <section className="space-y-2">
          <h3 className="font-semibold">Fathom summary</h3>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{conversation.providerSummary}</p>
        </section>
      ) : null}

      {conversation.actionItems?.length ? (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 font-semibold">
            <ListChecks className="h-4 w-4 text-primary" /> Action items
          </h3>
          <ul className="space-y-2">
            {conversation.actionItems.map((item, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span>
                  {item.text}
                  {item.owner || item.dueDate ? (
                    <span className="text-muted-foreground"> — {[item.owner, item.dueDate].filter(Boolean).join(", ")}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {scorecard ? (
        <section className="space-y-3 rounded-lg border p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 font-semibold">
              <Target className="h-4 w-4 text-primary" /> Playbook score
            </h3>
            <span className={cn("text-2xl font-bold", scoreTone(scorecard.totalScore))}>{scorecard.totalScore}%</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {scorecard.playbookName} (version {scorecard.playbookVersion})
          </p>
          <div className="space-y-3">
            {scorecard.criteria.map((criterion) => (
              <div key={criterion.criterionId} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium">
                    {criterion.name}
                    {criterion.weight > 1 ? <span className="ml-1 text-xs text-muted-foreground">×{criterion.weight}</span> : null}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {criterion.score}/{criterion.maxScore}
                  </span>
                </div>
                <Progress value={(criterion.score / criterion.maxScore) * 100} className="h-1.5" />
                {criterion.comment ? <p className="text-xs">{criterion.comment}</p> : null}
                {criterion.evidence ? (
                  <p className="border-l-2 pl-2 text-xs italic text-muted-foreground">“{criterion.evidence}”</p>
                ) : null}
              </div>
            ))}
          </div>
          {scorecard.strengths.length || scorecard.improvements.length ? (
            <div className="grid gap-3 pt-2 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">Went well</div>
                <ul className="list-disc space-y-1 pl-5 text-xs">
                  {scorecard.strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="mb-1 text-sm font-medium text-amber-700 dark:text-amber-400">To improve</div>
                <ul className="list-disc space-y-1 pl-5 text-xs">
                  {scorecard.improvements.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </section>
      ) : conversation.status === "done" ? (
        <p className="text-xs text-muted-foreground">
          No playbook score: set up the sales playbook in Settings &gt; Conversations, then summarise again.
        </p>
      ) : null}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Transcript</h3>
          {segments.length ? (
            <Button variant="ghost" size="sm" onClick={() => setShowTranscript((value) => !value)}>
              {showTranscript ? "Hide" : `Show (${segments.length} parts)`}
            </Button>
          ) : null}
        </div>
        {!segments.length ? <p className="text-sm text-muted-foreground">No transcript was received.</p> : null}
        {showTranscript ? (
          <div className="max-h-[480px] space-y-2 overflow-y-auto rounded-md border p-3 text-sm">
            {segments.map((segment, i) => (
              <p key={i}>
                <span className="mr-1 text-xs text-muted-foreground">{segment.timestamp}</span>
                <span className="font-medium">{segment.speaker}:</span> {segment.text}
              </p>
            ))}
            {truncated ? <p className="text-xs text-muted-foreground">The rest of this very long transcript was not stored.</p> : null}
          </div>
        ) : null}
      </section>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              The transcript, summary and score are removed from the CRM. Notes already added to the lead stay. The
              recording in Fathom is not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (await deleteOne(conversation._id)) onClose();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
