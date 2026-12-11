import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readableErrorMessage } from "@/lib/archive-error-toast";

function errorMessage(error: unknown) {
  return readableErrorMessage(error, "Failed to save email settings.");
}

export function EmailSettingsPanel() {
  const settings = useQuery(api.emailSenderSettings.getMyEmailSettings, {});
  const updateSettings = useMutation(api.emailSenderSettings.updateMyEmailSettings);
  const updateEmailDisplayName = useMutation(api.emailSenderSettings.updateMyEmailDisplayName);
  const [emailName, setEmailName] = useState("");
  const [isSavingName, setIsSavingName] = useState(false);
  const [localPart, setLocalPart] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setLocalPart(settings.localPart);
      setEmailName(settings.emailDisplayName);
    }
  }, [settings]);

  if (!settings) {
    return <Card className="p-6 text-sm text-muted-foreground">Loading email settings...</Card>;
  }

  const previewAddress = localPart.trim()
    ? `${localPart.trim().toLowerCase()}@${settings.domain}`
    : `your.name@${settings.domain}`;

  async function save() {
    setIsSaving(true);
    try {
      await updateSettings({ localPart });
      toast.success("Email settings saved", {
        description: "CRM emails will now use your personal sender address.",
      });
    } catch (error) {
      toast.error("Save failed", { description: errorMessage(error) });
    } finally {
      setIsSaving(false);
    }
  }

  async function saveEmailName() {
    setIsSavingName(true);
    try {
      await updateEmailDisplayName({ emailDisplayName: emailName });
      toast.success("Email name saved", {
        description: "Recipients now see this name in emails you send from the CRM.",
      });
    } catch (error) {
      toast.error("Save failed", { description: errorMessage(error) });
    } finally {
      setIsSavingName(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Personal email sender</h2>
              <p className="text-sm text-muted-foreground">
                CRM emails are sent from this address, and customer replies return directly to it.
              </p>
            </div>
          </div>
          <Badge variant={settings.configured ? "secondary" : "destructive"}>
            {settings.configured ? "Configured" : "Required before sending"}
          </Badge>
        </div>

        <div className="mt-6 space-y-2">
          <Label htmlFor="personal-email-local-part">Email address</Label>
          <div className="flex max-w-xl items-stretch">
            <Input
              id="personal-email-local-part"
              value={localPart}
              onChange={(event) => setLocalPart(event.target.value)}
              placeholder="your.name"
              autoComplete="off"
              maxLength={64}
              className="rounded-r-none"
              disabled={isSaving}
            />
            <div className="flex items-center rounded-r-md border border-l-0 bg-muted px-3 text-sm text-muted-foreground">
              @{settings.domain}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Enter only the part before @. The address must be your existing company mailbox.
          </p>
        </div>

        <div className="mt-5 max-w-xl rounded-lg border bg-muted/30 p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <ShieldCheck className="h-4 w-4 text-primary" /> Sender preview
          </div>
          <div className="mt-2 text-sm">
            From: {settings.displayName} &lt;{previewAddress}&gt;
          </div>
          <div className="mt-1 text-sm">Reply-To: {previewAddress}</div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {settings.updatedAt
              ? `Last updated ${new Date(settings.updatedAt).toLocaleString("en-ZA")}`
              : "No personal sender address has been saved yet."}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLocalPart(settings.localPart)}
              disabled={isSaving || localPart === settings.localPart}
            >
              Reset
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void save()}
              disabled={isSaving || !localPart.trim()}
            >
              {isSaving ? "Saving..." : "Save email address"}
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-6">
        <h2 className="text-base font-semibold">Name in emails</h2>
        <p className="text-sm text-muted-foreground">
          The name customers see on emails, demo confirmations, and meeting invitations. Inside the
          CRM you appear as {settings.crmName}.
        </p>
        <div className="mt-4 flex max-w-xl flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1 space-y-2">
            <Label htmlFor="email-display-name">Name shown to recipients</Label>
            <Input
              id="email-display-name"
              value={emailName}
              onChange={(event) => setEmailName(event.target.value)}
              placeholder={settings.crmName}
              maxLength={80}
              disabled={isSavingName}
            />
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => void saveEmailName()}
            disabled={isSavingName || emailName.trim() === settings.emailDisplayName.trim()}
          >
            {isSavingName ? "Saving..." : "Save name"}
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Leave blank to use your CRM name.</p>
      </Card>
    </div>
  );
}
