import { useQuery } from "convex/react";
import { AlertTriangle, FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";

/** Tells the user when WhatsApp cannot send yet, or is in test mode. */
export function WhatsAppStatusBanner({ onOpenSettings }: { onOpenSettings: () => void }) {
  const settings = useQuery(api.whatsapp.getSettings, {});
  if (!settings) return null;
  const problem = !settings.apiKeyConfigured
    ? "WhatsApp is not configured on the server yet (ZERNIO_API_KEY)."
    : !settings.account
      ? "No WhatsApp number is connected yet. Choose or connect one in Settings."
      : null;
  if (problem) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{problem}</span>
        </div>
        <Button size="sm" variant="outline" className="shrink-0" onClick={onOpenSettings}>
          Open WhatsApp settings
        </Button>
      </div>
    );
  }
  if (!settings.live) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-700/60 dark:bg-sky-950/30 dark:text-sky-200">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Test mode: messages only go to the test numbers{settings.testNumbers.length ? ` (${settings.testNumbers.length})` : " (none set yet)"}. Everyone else is logged as
          “not sent”. An admin switches to live sending on the server (ZERNIO_LIVE).
        </span>
      </div>
    );
  }
  return null;
}
