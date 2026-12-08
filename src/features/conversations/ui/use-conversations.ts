import { useCallback } from "react";
import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";

export function useConversationsAccess() {
  const { can, isLoading } = useSession();
  return { canView: can("conversations", "view"), sessionLoading: isLoading };
}

export function useConversationList(scope: "mine" | "all", enabled: boolean) {
  return usePaginatedQuery(api.conversations.listConversations, enabled ? { scope } : "skip", {
    initialNumItems: 25,
  });
}

export function useConversationActions() {
  const link = useMutation(api.conversations.linkConversation);
  const reprocess = useMutation(api.conversations.reprocessConversation);
  const remove = useMutation(api.conversations.deleteConversation);

  const linkTo = useCallback(
    async (conversationId: Id<"crm_conversations">, record: { kind: "lead" | "contact"; id: string } | null) => {
      try {
        await link({ conversationId, record });
        toast.success(record ? "Linked. The summary was added to its activity history." : "Unlinked.");
        return true;
      } catch (error) {
        toast.error(readableErrorMessage(error, "Couldn't link the conversation."));
        return false;
      }
    },
    [link],
  );

  const runAgain = useCallback(
    async (conversationId: Id<"crm_conversations">) => {
      try {
        await reprocess({ conversationId });
        toast.success("Queued. The summary will update in a minute or two.");
      } catch (error) {
        toast.error(readableErrorMessage(error, "Couldn't start the summary again."));
      }
    },
    [reprocess],
  );

  const deleteOne = useCallback(
    async (conversationId: Id<"crm_conversations">) => {
      try {
        await remove({ conversationId });
        toast.success("Conversation deleted.");
        return true;
      } catch (error) {
        toast.error(readableErrorMessage(error, "Couldn't delete the conversation."));
        return false;
      }
    },
    [remove],
  );

  return { linkTo, runAgain, deleteOne };
}

export function useFathomConnection() {
  const connection = useQuery(api.conversations.getFathomConnection, {});
  const connectAction = useAction(api.fathomActions.connectFathom);
  const disconnectAction = useAction(api.fathomActions.disconnectFathom);

  const connect = useCallback(
    async (apiKey: string) => {
      try {
        await connectAction({ apiKey });
        toast.success("Fathom connected. New recordings will appear in Conversations.");
        return true;
      } catch (error) {
        toast.error(readableErrorMessage(error, "Couldn't connect Fathom."));
        return false;
      }
    },
    [connectAction],
  );

  const disconnect = useCallback(async () => {
    try {
      const { webhookRemoved } = await disconnectAction({});
      if (webhookRemoved) toast.success("Fathom disconnected.");
      else toast.warning("Disconnected. Also remove the CRM webhook in Fathom > Settings > API Access.");
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't disconnect Fathom."));
    }
  }, [disconnectAction]);

  return { connection, connect, disconnect };
}
