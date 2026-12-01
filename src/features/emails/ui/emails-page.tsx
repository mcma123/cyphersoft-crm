import { useNavigate } from "@tanstack/react-router";
import { BarChart3, FileText, Mail, Send, Settings } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/lib/use-session";
import { Route as EmailsRoute } from "@/routes/emails";
import {
  availableEmailsSections,
  resolveEmailsSection,
  sendWithTemplateSearch,
  type EmailsSection,
} from "../application/emails-navigation";
import { EmailSettingsPanel } from "./email-settings-panel";
import { PriceListPanel } from "./price-list-panel";
import { ReportsPanel } from "./reports-panel";
import { SendPanel } from "./send-panel";
import { SignatureSettingsSection } from "./signature-settings-section";
import { BookingSettingsSection } from "./booking-settings-section";
import { TemplatesPanel } from "./templates-panel";

const SECTION_META: Record<EmailsSection, { label: string; icon: typeof Send }> = {
  send: { label: "Send", icon: Send },
  templates: { label: "Templates", icon: FileText },
  reports: { label: "Reports", icon: BarChart3 },
  settings: { label: "Settings", icon: Settings },
};

/** Emails module shell: Send, Templates, Reports, and Settings sections driven by the URL. */
export function EmailsPage() {
  const search = EmailsRoute.useSearch();
  const navigate = useNavigate({ from: "/emails" });
  const { can, isLoading } = useSession();

  if (isLoading) {
    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">
          <Card className="p-6 text-sm text-muted-foreground">Loading emails…</Card>
        </div>
      </AppShell>
    );
  }
  if (!can("emails")) return <NoAccess moduleName="Emails" />;

  const canEdit = can("emails", "edit");
  const sections = availableEmailsSections(canEdit);
  const active = resolveEmailsSection(search.section, canEdit);

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-4 py-6 sm:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Mail className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Emails</h1>
            <p className="text-sm text-muted-foreground">
              {canEdit
                ? "Send bulk emails, manage templates, review sending reports, and set up your sender, signature and price list."
                : "Review the emails you sent, and set up your sender address, signature, and the shared price list."}
            </p>
          </div>
        </div>

        <Tabs
          value={active}
          onValueChange={(value) => navigate({ search: { section: value as EmailsSection } })}
          className="space-y-4"
        >
          {sections.length > 1 ? (
            <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
              {sections.map((section) => {
                const { label, icon: Icon } = SECTION_META[section];
                return (
                  <TabsTrigger key={section} value={section} className="gap-1.5">
                    <Icon className="h-4 w-4" />
                    {label}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          ) : null}

          {canEdit ? (
            // Kept mounted so a draft survives switching to Templates or Settings and back.
            <TabsContent value="send" forceMount className="mt-0 data-[state=inactive]:hidden">
              <SendPanel
                templateId={search.templateId}
                onTemplateChange={(templateId) =>
                  navigate({
                    search: { section: "send", ...(templateId ? { templateId } : {}) },
                    replace: true,
                  })
                }
              />
            </TabsContent>
          ) : null}

          {canEdit ? (
            <TabsContent value="templates" className="mt-0">
              <TemplatesPanel onUseTemplate={(templateId) => navigate({ search: sendWithTemplateSearch(templateId) })} />
            </TabsContent>
          ) : null}

          <TabsContent value="reports" className="mt-0">
            <ReportsPanel
              search={search}
              onSearchChange={(reportSearch) =>
                navigate({ search: { section: "reports", ...reportSearch }, replace: true })
              }
            />
          </TabsContent>

          <TabsContent value="settings" className="mt-0 space-y-4">
            <EmailSettingsPanel />
            <SignatureSettingsSection />
            <BookingSettingsSection />
            <PriceListPanel />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
