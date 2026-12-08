import { useState } from "react";
import { useQuery } from "convex/react";
import { AudioLines } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useSession } from "@/lib/use-session";
import { cn } from "@/lib/utils";
import { formatConversationDate, formatDurationShort, scoreTone } from "./conversation-format";
import { ConversationDetailSheet } from "./conversation-detail-sheet";
import { ConversationStatusBadge } from "./conversation-status-badge";

/** "Meetings & calls" on a lead's detail drawer: recorded conversations linked to it. */
export function RecordConversationsSection({ leadId }: { leadId: Id<"crm_leads"> }) {
  const { can } = useSession();
  const enabled = can("conversations", "view");
  const rows = useQuery(api.conversations.listRecordConversations, enabled ? { leadId } : "skip");
  const [openId, setOpenId] = useState<Id<"crm_conversations"> | null>(null);
  if (!enabled || !rows || rows.length === 0) return null;

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <AudioLines className="h-4 w-4 text-primary" /> Meetings &amp; calls
      </h3>
      <div className="space-y-2">
        {rows.map((conversation) => (
          <button
            key={conversation._id}
            type="button"
            onClick={() => setOpenId(conversation._id)}
            className="w-full rounded-lg border p-3 text-left transition-colors hover:bg-muted/50"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium">{conversation.title}</span>
              {conversation.scorecard ? (
                <span className={cn("text-sm font-semibold", scoreTone(conversation.scorecard.totalScore))}>
                  {conversation.scorecard.totalScore}%
                </span>
              ) : (
                <ConversationStatusBadge status={conversation.status} />
              )}
            </div>
            <div className="text-xs text-muted-foreground">
              {formatConversationDate(conversation.startedAt)}
              {conversation.durationSec ? ` · ${formatDurationShort(conversation.durationSec)}` : ""} ·{" "}
              {conversation.ownerName}
            </div>
            {conversation.summary ? (
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{conversation.summary}</p>
            ) : null}
          </button>
        ))}
      </div>
      <ConversationDetailSheet conversationId={openId} onOpenChange={(open) => !open && setOpenId(null)} />
    </section>
  );
}
