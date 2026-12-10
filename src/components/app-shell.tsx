import { useEffect, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { HelpCircle, Plus } from "lucide-react";

import { AppSidebar } from "@/components/app-sidebar";
import { GlobalSearch } from "@/components/global-search";
import { NotificationCenter } from "@/components/notification-center";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { useSession } from "@/lib/use-session";
import { AskAiButton } from "@/features/assistant/ui/ask-ai-button";
import { MessagesTopBarButton } from "@/features/messages/ui/chat-presence";
import { useRegisterAppShell } from "@/features/assistant/ui/assistant-provider";

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { session, profile, isLoading, can } = useSession();
  useRegisterAppShell();

  useEffect(() => {
    // Allow SSR to render; on client, redirect unauthenticated users to /login.
    if (typeof window !== "undefined" && !isLoading && !session) {
      navigate({ to: "/login" });
    }
  }, [isLoading, session, navigate]);

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur">
            <SidebarTrigger className="text-foreground hover:bg-accent" />
            <Button
              size="sm"
              className="gap-1.5 bg-primary text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              <Plus className="h-4 w-4" />
              Create
            </Button>
            <GlobalSearch enabled={Boolean(session)} />
            <div className="ml-auto flex items-center gap-1">
              {session ? (
                <Badge variant="outline" className="mr-1 hidden text-[10px] md:inline-flex">
                  {profile}
                </Badge>
              ) : null}
              {session ? <AskAiButton /> : null}
              <MessagesTopBarButton enabled={Boolean(session) && can("messages", "view")} />
              <Button variant="ghost" size="icon" className="text-muted-foreground">
                <HelpCircle className="h-4 w-4" />
              </Button>
              <NotificationCenter
                enabled={Boolean(session)}
                demosEnabled={can("demos", "view")}
                quotesEnabled={can("quotes", "view")}
              />
            </div>
          </header>
          <main className="flex-1 overflow-x-hidden">{children}</main>
        </div>
      </div>
      <Toaster richColors position="top-right" />
    </SidebarProvider>
  );
}
