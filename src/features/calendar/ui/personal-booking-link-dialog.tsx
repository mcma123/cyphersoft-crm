import { useState } from "react";
import { useAction, useQuery } from "convex/react";
import { Copy, Link as LinkIcon, MessageCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

function errorText(error: unknown) {
  const data = (error as { data?: unknown })?.data;
  if (typeof data === "string") return data;
  return error instanceof Error ? error.message : "Please try again.";
}

/**
 * The signed-in salesperson's reusable booking link (/meet/<token>): copy it or share it on WhatsApp.
 * Whoever opens it picks a free time on the salesperson's Google Calendar and enters their details.
 */
export function PersonalBookingLinkDialog() {
  const link = useQuery(api.bookingLinks.getMyPersonalBookingLink);
  const createLink = useAction(api.bookingLinkActions.createMyPersonalBookingLink);
  const [creating, setCreating] = useState(false);

  if (!link?.canHaveLink) return null;
  const url = link.token && typeof window !== "undefined" ? `${window.location.origin}/meet/${link.token}` : null;
  const whatsappText = url ? `Book a meeting with me at a time that suits you: ${url}` : "";

  async function makeLink(replacing: boolean) {
    if (replacing && !window.confirm("Make a new link? The current link will stop working for anyone you already sent it to.")) {
      return;
    }
    setCreating(true);
    try {
      await createLink({});
      toast.success(replacing ? "New booking link created" : "Booking link created");
    } catch (error) {
      toast.error("Could not create the booking link", { description: errorText(error) });
    } finally {
      setCreating(false);
    }
  }

  async function copyLink() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Booking link copied");
    } catch {
      toast.error("Could not copy. Select the link and copy it instead.");
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <LinkIcon className="h-3.5 w-3.5" /> My booking link
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>My booking link</DialogTitle>
          <DialogDescription>
            Share this link on WhatsApp, in your signature, or anywhere else. People pick a free time on your
            Google Calendar, enter their details, and get a Google Meet invite. The meeting shows up as a demo
            on their lead (a new lead is created for you if they are not in the CRM yet).
          </DialogDescription>
        </DialogHeader>
        {link.missing.length ? (
          <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-900">
            Still needed: {link.missing.join("; ")}.
          </div>
        ) : null}
        {url ? (
          <div className="space-y-3">
            <Input readOnly value={url} onFocus={(event) => event.currentTarget.select()} aria-label="Booking link" />
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" className="gap-1.5" onClick={() => void copyLink()}>
                <Copy className="h-3.5 w-3.5" /> Copy link
              </Button>
              <Button asChild type="button" size="sm" variant="outline" className="gap-1.5">
                <a href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`} target="_blank" rel="noreferrer">
                  <MessageCircle className="h-3.5 w-3.5" /> Share on WhatsApp
                </a>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="gap-1.5"
                disabled={creating}
                onClick={() => void makeLink(true)}
              >
                <RefreshCw className="h-3.5 w-3.5" /> New link
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" disabled={creating} onClick={() => void makeLink(false)}>
            Create my booking link
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
