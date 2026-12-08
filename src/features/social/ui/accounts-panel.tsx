import { useEffect, useState } from "react";
import { useAction } from "convex/react";
import { AlertTriangle, CheckCircle2, LoaderCircle, Plus, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { SOCIAL_PLATFORM_KEYS, SOCIAL_PLATFORMS, type SocialPlatform } from "../../../../convex/social.lib";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { PLATFORM_ICONS, PLATFORM_COLORS, platformColor, platformIcon, platformLabel, type SocialAccount } from "./social-format";
import { socialError } from "./use-social";

const PENDING_KEY = "cyphersoft-social-connection";
type Connection = {
  connectionId: string;
  status: string;
  authUrl: string | null;
  options: Array<{ id: string; name: string; kind: string; detail: string | null }>;
  error: string | null;
};

export function AccountsPanel({
  accounts,
  canManage,
  statusUpdatesOn,
}: {
  accounts: SocialAccount[];
  canManage: boolean;
  statusUpdatesOn: boolean;
}) {
  const syncAccounts = useAction(api.socialActions.syncAccounts);
  const startConnection = useAction(api.socialActions.startConnection);
  const getConnection = useAction(api.socialActions.getConnection);
  const completeConnection = useAction(api.socialActions.completeConnection);
  const disconnect = useAction(api.socialActions.disconnectAccount);
  const registerWebhook = useAction(api.socialActions.registerWebhook);
  const [busy, setBusy] = useState<string | null>(null);
  const [selection, setSelection] = useState<Connection | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<SocialAccount | null>(null);

  async function run(key: string, work: () => Promise<unknown>, failure: string) {
    setBusy(key);
    try {
      await work();
      return true;
    } catch (error) {
      toast.error(socialError(error, failure));
      return false;
    } finally {
      setBusy(null);
    }
  }

  function handleConnection(connection: Connection) {
    if (connection.status === "awaiting_selection") {
      setSelection(connection);
      setChosen(new Set(connection.options.slice(0, 1).map((option) => option.id)));
    } else if (connection.status === "connected") {
      sessionStorage.removeItem(PENDING_KEY);
      toast.success("Account connected.");
    } else if (connection.status === "failed" || connection.status === "expired") {
      sessionStorage.removeItem(PENDING_KEY);
      toast.error(connection.error ?? "Connecting the account didn't work. Please try again.");
    }
  }

  // Coming back from the platform's sign-in page: finish the connection.
  useEffect(() => {
    if (!canManage) return;
    const pending = sessionStorage.getItem(PENDING_KEY);
    if (!pending) return;
    void run("return", async () => handleConnection(await getConnection({ connectionId: pending })), "Couldn't finish connecting.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  async function connect(platform: SocialPlatform) {
    await run(
      `connect-${platform}`,
      async () => {
        const connection = await startConnection({
          platform,
          returnUrl: `${window.location.origin}/social?tab=accounts`,
        });
        sessionStorage.setItem(PENDING_KEY, connection.connectionId);
        if (connection.authUrl) window.location.href = connection.authUrl;
        else handleConnection(connection);
      },
      "Couldn't start connecting.",
    );
  }

  const connectedCount = accounts.filter((account) => account.status === "connected").length;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle>Connected accounts</CardTitle>
            <CardDescription>
              {connectedCount} connected. Zernio's first two accounts are free (the WhatsApp number counts as one), then about
              $6 per account per month.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void run("sync", () => syncAccounts({}), "Couldn't refresh the accounts.")}>
            {busy === "sync" ? <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
            Refresh
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {accounts.length === 0 ? <p className="text-sm text-muted-foreground">No social accounts yet.</p> : null}
          {accounts.map((account) => {
            const Icon = platformIcon(account.platform);
            const healthy = account.status === "connected" && !account.restricted;
            return (
              <div key={account.zernioAccountId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                <div className="flex min-w-0 items-center gap-3">
                  {account.avatarUrl ? (
                    <img src={account.avatarUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted">
                      <Icon className={cn("h-4 w-4", platformColor(account.platform))} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                      <Icon className={cn("h-3.5 w-3.5", platformColor(account.platform))} />
                      {account.displayName}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {platformLabel(account.platform)}
                      {account.username ? ` · @${account.username}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {healthy ? (
                    <span className="flex items-center gap-1 text-xs text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> {account.status === "disconnected" ? "Needs reconnecting" : "Restricted by the platform"}
                    </span>
                  )}
                  {canManage && account.status === "disconnected" ? (
                    <Button size="sm" variant="outline" onClick={() => void connect(account.platform as SocialPlatform)}>
                      Reconnect
                    </Button>
                  ) : null}
                  {canManage ? (
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving(account)}>
                      <Unplug className="mr-1 h-3.5 w-3.5" /> Disconnect
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Connect an account</CardTitle>
            <CardDescription>You'll sign in on the platform and come back here. For Facebook and LinkedIn you then choose the pages to add.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {SOCIAL_PLATFORM_KEYS.map((platform) => {
              const Icon = PLATFORM_ICONS[platform];
              return (
                <Button key={platform} variant="outline" disabled={busy !== null} onClick={() => void connect(platform)}>
                  {busy === `connect-${platform}` ? (
                    <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Icon className={cn("mr-1.5 h-4 w-4", PLATFORM_COLORS[platform])} />
                  )}
                  {SOCIAL_PLATFORMS[platform].label}
                  <Plus className="ml-1 h-3 w-3 opacity-60" />
                </Button>
              );
            })}
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-muted-foreground">Only admins can connect or disconnect accounts.</p>
      )}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Instant status updates</CardTitle>
            <CardDescription>
              {statusUpdatesOn
                ? "On: Zernio tells the CRM the moment a post publishes or fails."
                : "Off: statuses are still checked every 15 minutes. Turn this on to see results straight away."}
            </CardDescription>
          </CardHeader>
          {!statusUpdatesOn ? (
            <CardContent>
              <Button variant="outline" disabled={busy !== null} onClick={() => void run("webhook", async () => {
                await registerWebhook({});
                toast.success("Instant status updates are on.");
              }, "Couldn't turn on status updates.")}>
                Turn on
              </Button>
            </CardContent>
          ) : null}
        </Card>
      ) : null}

      <Dialog open={selection !== null} onOpenChange={(open) => !open && setSelection(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Choose what to connect</DialogTitle>
            <DialogDescription>Pick the pages or company profiles the CRM should post to (up to 25).</DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {selection?.options.map((option) => (
              <label key={option.id} className="flex items-start gap-3 rounded-md border p-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={chosen.has(option.id)}
                  onCheckedChange={(checked) =>
                    setChosen((current) => {
                      const next = new Set(current);
                      if (checked === true) next.add(option.id);
                      else next.delete(option.id);
                      return next;
                    })
                  }
                />
                <span>
                  <span className="font-medium">{option.name}</span>
                  <span className="block text-xs capitalize text-muted-foreground">
                    {option.kind}
                    {option.detail ? ` · ${option.detail}` : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelection(null)}>
              Cancel
            </Button>
            <Button
              disabled={chosen.size === 0 || busy !== null}
              onClick={() =>
                selection &&
                void run("complete", async () => {
                  await completeConnection({ connectionId: selection.connectionId, optionIds: [...chosen] });
                  sessionStorage.removeItem(PENDING_KEY);
                  setSelection(null);
                  toast.success("Connected.");
                }, "Couldn't connect the selected pages.")
              }
            >
              Connect {chosen.size || ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {removing?.displayName}?</AlertDialogTitle>
            <AlertDialogDescription>
              The CRM can no longer post to this account. Scheduled posts for it will fail. Past posts stay on the platform.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                removing &&
                void run("disconnect", async () => {
                  await disconnect({ zernioAccountId: removing.zernioAccountId });
                  toast.success("Disconnected.");
                }, "Couldn't disconnect the account.")
              }
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
