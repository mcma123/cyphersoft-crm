import { useNavigate } from "@tanstack/react-router";
import { BarChart3, FileText, Inbox, MessageCircle, Send, Settings } from "lucide-react";
import { useQuery } from "convex/react";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/lib/use-session";
import { api } from "../../../../convex/_generated/api";
import { Route as WhatsAppRoute } from "@/routes/whatsapp";
import {
  availableWhatsAppSections,
  resolveWhatsAppSection,
  type WhatsAppSection,
} from "../application/whatsapp-navigation";
import { WhatsAppReportsPanel } from "./reports-panel";
import { WhatsAppResponsesPanel } from "./responses-panel";
import { WhatsAppSendPanel } from "./send-panel";
import { WhatsAppSettingsPanel } from "./settings-panel";
import { WhatsAppTemplatesPanel } from "./templates-panel";
import { WhatsAppStatusBanner } from "./status-banner";

const SECTION_META: Record<WhatsAppSection, { label: string; icon: typeof Send }> = {
  send: { label: "Send", icon: Send },
  responses: { label: "Responses", icon: Inbox },
  templates: { label: "Templates", icon: FileText },
  reports: { label: "Reports", icon: BarChart3 },
  settings: { label: "Settings", icon: Settings },
};

/** WhatsApp module: bulk WhatsApp follow-ups through Zernio (Send, Responses, Templates, Reports, Settings). */
export function WhatsAppPage() {
  const search = WhatsAppRoute.useSearch();
  const navigate = useNavigate({ from: "/whatsapp" });
  const { can, isLoading } = useSession();
  const unread = useQuery(api.whatsappInbox.unreadTotal, !isLoading && can("whatsapp") ? {} : "skip") ?? 0;

  if (isLoading) {
    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">
          <Card className="p-6 text-sm text-muted-foreground">Loading WhatsApp…</Card>
        </div>
      </AppShell>
    );
  }
  if (!can("whatsapp")) return <NoAccess moduleName="WhatsApp" />;

  const canEdit = can("whatsapp", "edit");
  const sections = availableWhatsAppSections(canEdit);
  const active = resolveWhatsAppSection(search.section, canEdit);
  const goTo = (section: WhatsAppSection) => navigate({ search: { section } });

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-4 py-6 sm:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">WhatsApp</h1>
            <p className="text-sm text-muted-foreground">
              {canEdit
                ? "Send WhatsApp follow-ups to leads, deals, contacts and organizations with approved templates, and track delivery, reads and replies."
                : "Review the WhatsApp messages you sent and the WhatsApp settings."}
            </p>
          </div>
        </div>

        <WhatsAppStatusBanner onOpenSettings={() => goTo("settings")} />

        <Tabs value={active} onValueChange={(value) => goTo(value as WhatsAppSection)} className="space-y-4">
          {sections.length > 1 ? (
            <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
              {sections.map((section) => {
                const { label, icon: Icon } = SECTION_META[section];
                return (
                  <TabsTrigger key={section} value={section} className="gap-1.5">
                    <Icon className="h-4 w-4" />
                    {label}
                    {section === "responses" && unread ? (
                      <span className="rounded-full bg-emerald-600 px-1.5 text-[10px] font-semibold leading-4 text-white">
                        {unread > 99 ? "99+" : unread}
                      </span>
                    ) : null}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          ) : null}

          {canEdit ? (
            // Kept mounted so a selection survives switching tabs.
            <TabsContent value="send" forceMount className="mt-0 data-[state=inactive]:hidden">
              <WhatsAppSendPanel />
            </TabsContent>
          ) : null}
          {canEdit ? (
            <TabsContent value="templates" className="mt-0">
              <WhatsAppTemplatesPanel onUse={() => goTo("send")} />
            </TabsContent>
          ) : null}
          <TabsContent value="responses" className="mt-0">
            <WhatsAppResponsesPanel />
          </TabsContent>
          <TabsContent value="reports" className="mt-0">
            <WhatsAppReportsPanel />
          </TabsContent>
          <TabsContent value="settings" className="mt-0">
            <WhatsAppSettingsPanel />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
