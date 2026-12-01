import { ExternalLink, RefreshCw, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { previewTemplateText, slotPlaceholder, templateParamSlots } from "../../../../convex/whatsapp.lib";
import { WhatsAppBubble } from "./send-panel";
import { useWhatsAppTemplates } from "./use-whatsapp-templates";

const STATUS_STYLE: Record<string, string> = {
  APPROVED: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  PENDING: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  REJECTED: "border-red-300 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-950/40 dark:text-red-300",
};

/** WhatsApp > Templates: the connected number's templates from Zernio (created and approved there). */
export function WhatsAppTemplatesPanel({ onUse }: { onUse: () => void }) {
  const { templates, error, loading, refresh, ready } = useWhatsAppTemplates();
  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          WhatsApp follow-ups use templates approved by Meta. Create or edit them in Zernio (WhatsApp &gt; Templates), using
          numbered placeholders such as {"{{1}}"} for the name. Approval usually takes minutes to a day.
        </p>
        <div className="flex shrink-0 gap-2">
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href="https://zernio.com/dashboard" target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" /> Open Zernio
            </a>
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5" disabled={loading || !ready} onClick={() => void refresh()}>
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /> Refresh
          </Button>
        </div>
      </Card>
      {error ? <Card className="p-4 text-sm text-destructive">{error}</Card> : null}
      {!ready ? (
        <Card className="p-6 text-sm text-muted-foreground">Connect a WhatsApp number in Settings to see its templates.</Card>
      ) : templates === undefined ? (
        <Card className="p-6 text-sm text-muted-foreground">Loading templates…</Card>
      ) : templates.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">No templates yet. Create one in Zernio, then refresh.</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((template) => {
            const slots = templateParamSlots(template);
            return (
              <Card key={`${template.name}|${template.language}`} className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{template.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {template.language}
                      {template.category ? ` · ${template.category.toLowerCase()}` : ""}
                      {` · ${slots.length} value${slots.length === 1 ? "" : "s"}`}
                    </div>
                  </div>
                  <Badge variant="outline" className={cn("shrink-0 text-xs", STATUS_STYLE[template.status.toUpperCase()])}>
                    {template.status.toLowerCase()}
                  </Badge>
                </div>
                <WhatsAppBubble text={previewTemplateText(template, slots.map(slotPlaceholder))} />
                {template.sendable ? (
                  <Button size="sm" variant="outline" className="mt-auto gap-1.5 self-start" onClick={onUse}>
                    <Send className="h-4 w-4" /> Use in Send
                  </Button>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
