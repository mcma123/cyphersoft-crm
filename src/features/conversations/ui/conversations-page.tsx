import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { AudioLines, LoaderCircle, Settings2, Target } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { SOURCE_LABELS, formatConversationDate, formatDurationShort, scoreTone } from "./conversation-format";
import { ConversationDetailSheet } from "./conversation-detail-sheet";
import { ConversationStatusBadge } from "./conversation-status-badge";
import { useConversationList, useConversationsAccess } from "./use-conversations";

export function ConversationsPage({ initialConversationId = null }: { initialConversationId?: string | null }) {
  const { canView, sessionLoading } = useConversationsAccess();
  const viewer = useQuery(api.conversations.getConversationViewer, canView ? {} : "skip");
  const fathom = useQuery(api.conversations.getFathomConnection, canView ? {} : "skip");
  const playbook = useQuery(api.conversations.getActivePlaybook, canView ? {} : "skip");
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [openId, setOpenId] = useState<Id<"crm_conversations"> | null>(
    initialConversationId as Id<"crm_conversations"> | null,
  );
  useEffect(() => {
    if (initialConversationId) setOpenId(initialConversationId as Id<"crm_conversations">);
  }, [initialConversationId]);
  const effectiveScope = viewer?.canSeeAll ? scope : "mine";
  const list = useConversationList(effectiveScope, canView);

  if (!canView && !sessionLoading) return <NoAccess moduleName="Conversations" />;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-6 md:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <AudioLines className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Conversations</h1>
              <p className="text-sm text-muted-foreground">
                Recorded meetings and calls with AI summaries, action items and a score against the sales playbook.
                Each one is added to the matching lead's activity.
              </p>
            </div>
          </div>
          <Button asChild variant="outline" data-assistant-target="conversations-settings">
            <Link to="/settings" search={{ section: "conversations" }}>
              <Settings2 className="mr-1.5 h-4 w-4" /> Fathom &amp; playbook settings
            </Link>
          </Button>
        </div>

        {fathom === null ? (
          <Alert>
            <AudioLines className="h-4 w-4" />
            <AlertTitle>Where conversations come from</AlertTitle>
            <AlertDescription>
              Google Meets booked from the CRM come in automatically once transcribed. For Zoom, Teams or meetings booked
              elsewhere, connect the free Fathom recorder in Settings &gt; Conversations.
            </AlertDescription>
          </Alert>
        ) : null}
        {playbook === null ? (
          <Alert>
            <Target className="h-4 w-4" />
            <AlertTitle>No sales playbook yet</AlertTitle>
            <AlertDescription>
              Conversations get a summary, but no score until{" "}
              {viewer?.canEditPlaybook ? "you set up" : "an admin or sales manager sets up"} the playbook in Settings &gt;
              Conversations.
            </AlertDescription>
          </Alert>
        ) : null}

        {viewer?.canSeeAll ? (
          <Tabs value={scope} onValueChange={(value) => setScope(value as "mine" | "all")}>
            <TabsList>
              <TabsTrigger value="mine">My conversations</TabsTrigger>
              <TabsTrigger value="all">Everyone's</TabsTrigger>
            </TabsList>
          </Tabs>
        ) : null}

        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Conversation</TableHead>
                  <TableHead>Linked to</TableHead>
                  {effectiveScope === "all" ? <TableHead>Salesperson</TableHead> : null}
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Score</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.results.map((conversation) => (
                  <TableRow key={conversation._id} className="cursor-pointer" onClick={() => setOpenId(conversation._id)}>
                    <TableCell>
                      <div className="font-medium">{conversation.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatConversationDate(conversation.startedAt)}
                        {conversation.durationSec ? ` · ${formatDurationShort(conversation.durationSec)}` : ""} ·{" "}
                        {SOURCE_LABELS[conversation.source]}
                      </div>
                    </TableCell>
                    <TableCell>
                      {conversation.linkedLabel ? (
                        <span className="text-sm">{conversation.linkedLabel}</span>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          Not linked
                        </Badge>
                      )}
                    </TableCell>
                    {effectiveScope === "all" ? <TableCell className="text-sm">{conversation.ownerName}</TableCell> : null}
                    <TableCell>
                      <ConversationStatusBadge status={conversation.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      {conversation.scorecard ? (
                        <span className={cn("font-semibold tabular-nums", scoreTone(conversation.scorecard.totalScore))}>
                          {conversation.scorecard.totalScore}%
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {list.status === "LoadingFirstPage" ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                      <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" /> Loading conversations...
                    </TableCell>
                  </TableRow>
                ) : list.results.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                      No conversations yet. Recordings from Fathom appear here a few minutes after a meeting ends.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        {list.status === "CanLoadMore" || list.status === "LoadingMore" ? (
          <div className="flex justify-center">
            <Button variant="outline" disabled={list.status === "LoadingMore"} onClick={() => list.loadMore(25)}>
              {list.status === "LoadingMore" ? "Loading..." : "Load more"}
            </Button>
          </div>
        ) : null}
      </div>
      <ConversationDetailSheet conversationId={openId} onOpenChange={(open) => !open && setOpenId(null)} />
    </AppShell>
  );
}
