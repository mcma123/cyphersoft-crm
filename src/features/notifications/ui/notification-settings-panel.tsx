import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, Mail } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import {
  ADMIN_ONLY_PREFERENCES,
  NOTIFICATION_PREFERENCES,
  NOTIFICATION_PREFERENCE_INFO,
  type NotificationPreference,
} from "../../../../convex/notificationEmails.lib";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { readableErrorMessage } from "@/lib/archive-error-toast";

/** Settings > Notifications: which automated emails this user gets, plus a test email. */
export function NotificationSettingsPanel() {
  const settings = useQuery(api.notificationEmails.getMyNotificationSettings, {});
  const update = useMutation(api.notificationEmails.updateMyNotificationSettings);
  const sendTest = useAction(api.notificationEmailActions.sendTestNotification);
  const [testing, setTesting] = useState(false);

  async function toggle(preference: NotificationPreference, enabled: boolean) {
    try {
      await update({ preference, enabled });
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't save that setting."));
    }
  }

  async function test() {
    setTesting(true);
    try {
      const result = await sendTest({});
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    } catch (error) {
      toast.error(readableErrorMessage(error, "Couldn't send the test email."));
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Notification emails</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {settings?.email ? (
              <>
                Sent to <span className="font-medium text-foreground">{settings.email}</span>.
                In-app reminders still show either way.
              </>
            ) : (
              "Choose which automatic emails you get."
            )}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={testing || !settings?.email}
          onClick={() => void test()}
        >
          {testing ? (
            <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <Mail className="mr-1.5 h-4 w-4" />
          )}
          Send me a test email
        </Button>
      </div>

      {settings && !settings.email ? (
        <Alert className="mt-4">
          <AlertDescription className="text-sm">
            You don't have an email address set up yet, so no notification emails can reach you.{" "}
            <Link to="/emails" search={{ section: "settings" }} className="font-medium underline">
              Set it up in Emails &gt; Settings
            </Link>
            .
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="mt-4 divide-y divide-border">
        {settings === undefined ? (
          <p className="py-3 text-sm text-muted-foreground">
            <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" /> Loading…
          </p>
        ) : (
          NOTIFICATION_PREFERENCES.filter(
            (preference) => settings?.isAdmin || !ADMIN_ONLY_PREFERENCES.has(preference),
          ).map((preference) => {
            const info = NOTIFICATION_PREFERENCE_INFO[preference];
            const id = `notification-${preference}`;
            return (
              <div key={preference} className="flex items-center justify-between gap-4 py-3">
                <label htmlFor={id} className="min-w-0 cursor-pointer">
                  <div className="text-sm font-medium">{info.label}</div>
                  <div className="text-xs text-muted-foreground">{info.description}</div>
                </label>
                <Switch
                  id={id}
                  checked={settings?.prefs[preference] ?? true}
                  disabled={!settings}
                  onCheckedChange={(checked) => void toggle(preference, checked)}
                />
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}
