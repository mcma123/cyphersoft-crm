import { useState } from "react";
import { CalendarCheck2, Link2, Unplug, Video } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { CalendarProvider } from "./use-calendar-page";

type Integration = {
  provider: string;
  status: string;
  providerEmail: string | null;
  connectedAt: string | null;
  bookingReady?: boolean;
  meetAccessReady?: boolean;
};

type Props = {
  integrations: Integration[];
  onConnect: (provider: CalendarProvider) => Promise<void>;
  onDisconnect: (provider: CalendarProvider) => Promise<unknown>;
};

const providers = [
  { key: "google_meet" as const, name: "Google Meet", icon: CalendarCheck2 },
  { key: "zoom" as const, name: "Zoom", icon: Video },
];

export function CalendarIntegrationsDialog({ integrations, onConnect, onDisconnect }: Props) {
  const [pendingProvider, setPendingProvider] = useState<CalendarProvider | null>(null);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5" data-assistant-target="calendar-integrations">
          <Link2 className="h-3.5 w-3.5" /> Integrations
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Calendar integrations</DialogTitle>
          <DialogDescription>
            Connect your company Google and Zoom accounts to create hosted meetings.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {providers.map((provider) => {
            const integration = integrations.find((item) => item.provider === provider.key);
            const connected = integration?.status === "connected";
            const needsReconnect = integration?.status === "reauthorization_required";
            // Older Google connections lack the free/busy (booking links) or Meet settings permission.
            const needsBookingPermission =
              provider.key === "google_meet" &&
              connected &&
              (integration?.bookingReady === false || integration?.meetAccessReady === false);
            const Icon = provider.icon;
            return (
              <div key={provider.key} className="flex items-center gap-3 rounded-lg border p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{provider.name}</span>
                    <Badge variant={connected ? "secondary" : "outline"}>
                      {connected
                        ? "Connected"
                        : needsReconnect
                          ? "Reconnect required"
                          : "Not connected"}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {integration?.providerEmail || "No provider account connected"}
                  </p>
                  {needsBookingPermission ? (
                    <p className="mt-1 text-xs text-amber-700">
                      {integration?.bookingReady === false
                        ? "Reconnect Google to enable booking links and let guests join your Meet links without waiting to be let in."
                        : "Reconnect Google so guests can join your Meet links without waiting to be let in."}
                    </p>
                  ) : null}
                </div>
                {needsBookingPermission ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={pendingProvider === provider.key}
                    onClick={async () => {
                      setPendingProvider(provider.key);
                      try {
                        await onConnect(provider.key);
                      } catch (error) {
                        setPendingProvider(null);
                        toast.error(`Could not reconnect ${provider.name}`, {
                          description: error instanceof Error ? error.message : "Please try again.",
                        });
                      }
                    }}
                  >
                    Reconnect
                  </Button>
                ) : connected ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pendingProvider === provider.key}
                    onClick={async () => {
                      setPendingProvider(provider.key);
                      try {
                        await onDisconnect(provider.key);
                        toast.success(`${provider.name} disconnected`);
                      } catch (error) {
                        toast.error("Could not disconnect provider", {
                          description: error instanceof Error ? error.message : "Please try again.",
                        });
                      } finally {
                        setPendingProvider(null);
                      }
                    }}
                    className="gap-1.5"
                  >
                    <Unplug className="h-3.5 w-3.5" /> Disconnect
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={pendingProvider === provider.key}
                    onClick={async () => {
                      setPendingProvider(provider.key);
                      try {
                        await onConnect(provider.key);
                      } catch (error) {
                        setPendingProvider(null);
                        toast.error(`Could not connect ${provider.name}`, {
                          description: error instanceof Error ? error.message : "Please try again.",
                        });
                      }
                    }}
                  >
                    {needsReconnect ? "Reconnect" : "Connect"}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <p className="w-full text-left text-xs text-muted-foreground">
            Provider credentials are stored encrypted and are only used for meetings you create and,
            for Google, to show your free times on booking links you send.
          </p>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
