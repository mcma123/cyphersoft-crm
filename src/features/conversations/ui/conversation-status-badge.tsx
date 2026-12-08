import { LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, type Conversation } from "./conversation-format";

export function ConversationStatusBadge({ status }: { status: Conversation["status"] }) {
  const busy = status === "pending" || status === "processing";
  return (
    <Badge
      variant={status === "failed" ? "destructive" : "outline"}
      className={cn(status === "done" && "border-emerald-500/40 text-emerald-700 dark:text-emerald-400")}
    >
      {busy ? <LoaderCircle className="mr-1 h-3 w-3 animate-spin" /> : null}
      {STATUS_LABELS[status]}
    </Badge>
  );
}
