import { useState } from "react";
import { DoorOpen, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type Props = {
  integration: { status: string; meetAccessReady?: boolean } | undefined;
  onReconnect: () => Promise<void>;
};

/**
 * Shown while the user's Google connection lacks the Meet create permission: until they reconnect,
 * new Meet links use Google Calendar's default and guests must "Ask to join". Links that already
 * exist can't be changed by the CRM (Google forbids it); the organizer opens them in Google Calendar.
 */
export function MeetAccessBanner({ integration, onReconnect }: Props) {
  const [pending, setPending] = useState(false);
  if (integration?.status !== "connected" || integration.meetAccessReady !== false) return null;

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
      <DoorOpen className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">Guests still have to "Ask to join" your new Google Meet meetings.</span>{" "}
        Reconnect Google once so every new meeting lets everyone join directly. For meetings already booked,
        open the event in Google Calendar, click the Meet settings gear and set Meeting access to Open.
      </p>
      <Button
        size="sm"
        disabled={pending}
        className="gap-1.5"
        onClick={async () => {
          setPending(true);
          try {
            await onReconnect();
          } catch (error) {
            setPending(false);
            toast.error("Could not reconnect Google", {
              description: error instanceof Error ? error.message : "Please try again.",
            });
          }
        }}
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        Reconnect Google
      </Button>
    </div>
  );
}
