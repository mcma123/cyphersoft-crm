import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAssistant } from "./assistant-provider";

/** "Ask AI" in the app header: opens (or closes) the assistant drawer. Shortcut: Ctrl/Cmd + J. */
export function AskAiButton() {
  const { drawerOpen, toggleDrawer } = useAssistant();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={toggleDrawer}
      aria-pressed={drawerOpen}
      title="Ask AI (Ctrl+J)"
      data-assistant-target="ask-ai"
      className={cn("gap-1.5 text-foreground", drawerOpen && "bg-accent text-accent-foreground")}
    >
      <Sparkles className="h-4 w-4 text-primary" />
      Ask AI
    </Button>
  );
}
