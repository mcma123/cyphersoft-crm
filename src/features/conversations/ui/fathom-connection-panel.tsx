import { useState } from "react";
import { AudioLines, CheckCircle2, ExternalLink, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatConversationDate } from "./conversation-format";
import { useFathomConnection } from "./use-conversations";

/** Each user connects their own Fathom account (Fathom API keys are per user). */
export function FathomConnectionPanel() {
  const { connection, connect, disconnect } = useFathomConnection();
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const ok = await connect(apiKey);
    setBusy(false);
    if (ok) setApiKey("");
  }

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
          <AudioLines className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-base font-semibold">Fathom meeting recorder</h2>
          <p className="text-sm text-muted-foreground">
            Fathom (free) records and transcribes your Google Meet, Zoom and Teams meetings. Once connected, each finished
            recording comes into Conversations, gets an AI summary and playbook score, and is added to the matching lead.
          </p>
        </div>
      </div>

      {connection === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : connection ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              Connected on {formatConversationDate(Date.parse(connection.connectedAt))}.{" "}
              {connection.lastEventAt
                ? `Last recording received ${formatConversationDate(Date.parse(connection.lastEventAt))} (${connection.eventsReceived} so far).`
                : "No recordings received yet — they arrive a few minutes after a meeting ends."}
            </span>
          </div>
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await disconnect();
              setBusy(false);
            }}
          >
            Disconnect Fathom
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>
              Sign up or log in at{" "}
              <a className="text-primary underline" href="https://fathom.video" target="_blank" rel="noreferrer">
                fathom.video <ExternalLink className="inline h-3 w-3" />
              </a>{" "}
              with your work Google account, and let it join your meetings.
            </li>
            <li>In Fathom, open Settings &gt; API Access and create an API key.</li>
            <li>Paste the key below. The CRM sets up the rest.</li>
          </ol>
          <div className="space-y-2">
            <Label htmlFor="fathom-api-key">Fathom API key</Label>
            <div className="flex gap-2">
              <Input
                id="fathom-api-key"
                type="password"
                autoComplete="off"
                placeholder="Paste your Fathom API key"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
              />
              <Button disabled={busy || apiKey.trim().length < 10} onClick={() => void submit()}>
                {busy ? <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Connect
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              The key is stored encrypted and only used to set up and remove the connection. Tell meeting guests the call
              is being recorded.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}
