import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { CheckCircle2, Link2, Loader2, PlugZap, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "../../../../convex/_generated/api";
import { formatWhatsAppNumber } from "../../../../convex/whatsapp.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";

type Account = { accountId: string; label: string; phoneNumber: string | null; profileId: string | null };

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      ) : (
        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      )}
      <span>{children}</span>
    </li>
  );
}

const message = (error: unknown) => readableErrorMessage(error, "Something went wrong. Please try again.");

/** WhatsApp > Settings: the Zernio connection, the sending number, delivery updates, and opt-outs. */
export function WhatsAppSettingsPanel() {
  const settings = useQuery(api.whatsapp.getSettings, {});
  const optOuts = useQuery(api.whatsapp.listOptOuts, {});
  const listAccounts = useAction(api.zernio.listAccounts);
  const selectAccount = useAction(api.zernio.selectAccount);
  const registerWebhook = useAction(api.zernio.registerWebhook);
  const getConnectUrl = useAction(api.zernio.getConnectUrl);
  const addOptOut = useMutation(api.whatsapp.addOptOut);
  const removeOptOut = useMutation(api.whatsapp.removeOptOut);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [optOutPhone, setOptOutPhone] = useState("");

  if (settings === undefined) return <Card className="p-6 text-sm text-muted-foreground">Loading settings…</Card>;
  const canManage = settings.canManage;

  async function run(key: string, task: () => Promise<void>) {
    setBusy(key);
    try {
      await task();
    } catch (error) {
      toast.error(message(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="font-semibold">Connection</h2>
          <p className="text-sm text-muted-foreground">Messages are sent through Zernio from your WhatsApp Business number.</p>
        </div>
        <ul className="space-y-2">
          <Check ok={settings.apiKeyConfigured}>Zernio API key set on the server</Check>
          <Check ok={Boolean(settings.account)}>
            WhatsApp number:{" "}
            {settings.account ? (
              <span className="font-medium">
                {settings.account.phoneNumber ? formatWhatsAppNumber(settings.account.phoneNumber.replace(/\D/g, "")) : settings.account.label}
              </span>
            ) : (
              "not chosen yet"
            )}
          </Check>
          <Check ok={Boolean(settings.account?.webhookRegistered)}>Delivery, read and reply updates</Check>
          <Check ok={settings.live}>
            {settings.live ? (
              "Live: messages go to everyone selected"
            ) : (
              <>
                Test mode: only{" "}
                {settings.testNumbers.length
                  ? settings.testNumbers.map((number) => formatWhatsAppNumber(number)).join(", ")
                  : "the test numbers (none set)"}{" "}
                get messages
              </>
            )}
          </Check>
        </ul>

        {canManage ? (
          <div className="space-y-3 border-t pt-4">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={!settings.apiKeyConfigured || busy !== null}
                onClick={() =>
                  run("accounts", async () => {
                    const found = await listAccounts({});
                    setAccounts(found);
                    if (!found.length) toast.info("No WhatsApp number is connected in Zernio yet.");
                  })
                }
              >
                {busy === "accounts" ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
                {settings.account ? "Change number" : "Choose number"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={!settings.apiKeyConfigured || busy !== null}
                onClick={() =>
                  run("connect", async () => {
                    const url = await getConnectUrl({ redirectUrl: `${window.location.origin}/whatsapp?section=settings` });
                    window.location.href = url;
                  })
                }
              >
                {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                Connect a new WhatsApp number
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!settings.account || !settings.webhookSecretConfigured || busy !== null}
                title={settings.webhookSecretConfigured ? undefined : "Set ZERNIO_WEBHOOK_SECRET on the server first."}
                onClick={() =>
                  run("webhook", async () => {
                    await registerWebhook({});
                    toast.success("Delivery and reply updates are on.");
                  })
                }
              >
                {busy === "webhook" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {settings.account?.webhookRegistered ? "Re-register updates" : "Turn on delivery updates"}
              </Button>
            </div>
            {accounts?.length ? (
              <div className="space-y-1.5">
                <Label className="text-xs">WhatsApp numbers in Zernio</Label>
                <Select
                  value={settings.account?.accountId}
                  onValueChange={(accountId) =>
                    run("select", async () => {
                      const account = await selectAccount({ accountId });
                      toast.success(`Sending from ${account.phoneNumber ?? account.label}.`);
                    })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose the number to send from" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((account) => (
                      <SelectItem key={account.accountId} value={account.accountId}>
                        {account.label}
                        {account.phoneNumber && account.phoneNumber !== account.label ? ` · ${account.phoneNumber}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="border-t pt-4 text-xs text-muted-foreground">Admins and Sales Managers manage these settings.</p>
        )}
      </Card>

      <Card className="space-y-4 p-5">
        <div>
          <h2 className="font-semibold">Opted out</h2>
          <p className="text-sm text-muted-foreground">
            These numbers never get WhatsApp messages. People who reply STOP are added automatically.
          </p>
        </div>
        {canManage ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run("optout", async () => {
                const result = await addOptOut({ phone: optOutPhone });
                setOptOutPhone("");
                toast.success(result.added ? "Number opted out." : "That number is already opted out.");
              });
            }}
          >
            <Input
              value={optOutPhone}
              onChange={(event) => setOptOutPhone(event.target.value)}
              placeholder="e.g. 082 123 4567"
              aria-label="Phone number to opt out"
            />
            <Button type="submit" size="sm" disabled={!optOutPhone.trim() || busy !== null}>
              Add
            </Button>
          </form>
        ) : null}
        {optOuts === undefined ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : optOuts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody has opted out.</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
            {optOuts.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{formatWhatsAppNumber(row.phone)}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {row.reason} · {new Date(row.createdAt).toLocaleDateString("en-ZA")}
                  </div>
                </div>
                {canManage ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0"
                    aria-label={`Remove ${row.phone}`}
                    onClick={() => void run("remove", async () => { await removeOptOut({ id: row.id }); })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : (
                  <Badge variant="outline">Opted out</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
