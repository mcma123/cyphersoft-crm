import { useEffect, useRef } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { Maximize2, PanelRightOpen, Plus, Settings2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { MyAiModelPanel } from "./ai-settings-panels";
import { AssistantChat } from "./assistant-chat";
import { useAssistant } from "./assistant-provider";
import { ConversationPicker } from "./conversation-picker";
import { VoiceInputButton } from "./voice-input-button";

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={onClick} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

function ModelSettingsButton() {
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="AI model settings">
              <Settings2 className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">AI model settings</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-80">
        <div className="mb-2 text-sm font-semibold">My AI model</div>
        <MyAiModelPanel compact />
      </PopoverContent>
    </Popover>
  );
}

const voiceAccessory = ({ setDraft, disabled }: { setDraft: (text: string) => void; disabled: boolean }) => (
  <VoiceInputButton onTranscript={setDraft} disabled={disabled} />
);

/** Right-hand chat drawer opened by "Ask AI" (like a docked side panel; the page stays usable). */
function AssistantDrawer() {
  const { drawerOpen, closeDrawer, newConversation } = useAssistant();
  const navigate = useNavigate();
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeDrawer();
    }
    window.addEventListener("keydown", onKeyDown);
    panelRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, closeDrawer]);

  return (
    <aside
      ref={panelRef}
      role="dialog"
      aria-label="AI assistant"
      aria-hidden={!drawerOpen}
      inert={!drawerOpen ? true : undefined}
      className={cn(
        "fixed inset-y-0 right-0 z-40 flex w-full max-w-[440px] flex-col border-l border-border bg-background shadow-2xl transition-transform duration-200 ease-out",
        drawerOpen ? "translate-x-0" : "pointer-events-none translate-x-full",
      )}
    >
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-2">
        <ConversationPicker />
        <div className="ml-auto flex items-center">
          <IconButton label="New conversation" onClick={newConversation}>
            <Plus className="h-4 w-4" />
          </IconButton>
          <ModelSettingsButton />
          <IconButton
            label="Open in full page"
            onClick={() => {
              closeDrawer();
              void navigate({ to: "/assistant" });
            }}
          >
            <Maximize2 className="h-4 w-4" />
          </IconButton>
          <IconButton label="Close (Esc)" onClick={closeDrawer}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      </header>
      {drawerOpen ? <AssistantChat variant="drawer" inputAccessory={voiceAccessory} /> : null}
    </aside>
  );
}

/** Floating button + small pop-up for quick requests. */
function QuickChat() {
  const { quickOpen, setQuickOpen, openDrawer, newConversation } = useAssistant();
  return (
    <>
      {quickOpen ? (
        <div
          role="dialog"
          aria-label="Quick AI chat"
          className="fixed bottom-24 right-6 z-40 flex h-[560px] max-h-[calc(100vh-8rem)] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
        >
          <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-primary px-3 text-primary-foreground">
            <Sparkles className="h-4 w-4" />
            <span className="text-sm font-semibold">Quick chat</span>
            <div className="ml-auto flex items-center">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-primary-foreground hover:bg-white/10 hover:text-primary-foreground"
                onClick={newConversation}
                aria-label="New conversation"
                title="New conversation"
              >
                <Plus className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-primary-foreground hover:bg-white/10 hover:text-primary-foreground"
                onClick={openDrawer}
                aria-label="Open in side panel"
                title="Open in side panel"
              >
                <PanelRightOpen className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-primary-foreground hover:bg-white/10 hover:text-primary-foreground"
                onClick={() => setQuickOpen(false)}
                aria-label="Close quick chat"
                title="Close"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </header>
          <AssistantChat variant="quick" inputAccessory={voiceAccessory} />
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => setQuickOpen(!quickOpen)}
        aria-label={quickOpen ? "Close quick AI chat" : "Open quick AI chat"}
        aria-expanded={quickOpen}
        className="fixed bottom-6 right-6 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[oklch(0.55_0.11_190)] text-primary-foreground shadow-lg ring-4 ring-primary/10 transition hover:scale-105 focus-visible:outline-none focus-visible:ring-ring"
      >
        {quickOpen ? <X className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}
      </button>
    </>
  );
}

/**
 * The drawer and the floating quick chat. Rendered once above the router (so they survive page
 * changes) and only shown on signed-in app pages. The full /assistant page has its own chat.
 */
export function AssistantSurfaces() {
  const { inApp, drawerOpen } = useAssistant();
  const { isAuthenticated } = useConvexAuth();
  const onAssistantPage = useRouterState({ select: (state) => state.location.pathname === "/assistant" });
  if (!inApp || !isAuthenticated || onAssistantPage) return null;
  return (
    <TooltipProvider delayDuration={300}>
      <AssistantDrawer />
      {!drawerOpen ? <QuickChat /> : null}
    </TooltipProvider>
  );
}
