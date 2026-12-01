import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ExternalLink, Loader2, Mail, MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getLeadWhatsAppUrl } from "@/features/leads/domain";
import { LeadEmailDialog } from "@/features/leads/ui/lead-email-dialog";
import { useSession } from "@/lib/use-session";
import { api } from "../../../../convex/_generated/api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Bottom of the Demos details sheet: the demo's lead (its source lead, else its deal's lead, else the
 * deal's contact) with click-to-call, WhatsApp and email, so a salesperson can reach the demo person.
 * Archived leads are shown too; contact through them opens normally but is not logged on the lead.
 */
export function DemoLeadDetails({ demoId }: { demoId: string }) {
  const { can } = useSession();
  const details = useQuery(api.demos.getDemoLeadDetails, { demoId: demoId as never });
  const recordWhatsApp = useMutation(api.leads.recordLeadWhatsAppContact);
  const [isEmailOpen, setIsEmailOpen] = useState(false);

  if (details === undefined) {
    return (
      <Section>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading lead…
        </p>
      </Section>
    );
  }
  if (!details) {
    return (
      <Section>
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          This demo isn't linked to a lead.
        </p>
      </Section>
    );
  }

  // Logged contact (activity, 0% → 10%) needs an active lead and Leads edit, like the lead pop-up.
  const canLogOnLead = Boolean(details.leadId) && !details.archived && can("leads", "edit");
  const whatsAppUrl = getLeadWhatsAppUrl({ mobile: details.mobile, phone: details.phone });
  const email = details.email && EMAIL_PATTERN.test(details.email) ? details.email : null;
  const numbers = [
    { label: "Mobile", value: details.mobile },
    { label: "Phone", value: details.phone },
  ].filter((number): number is { label: string; value: string } => Boolean(number.value));

  return (
    <Section archived={details.archived}>
      <div className="space-y-4 rounded-lg border border-primary/30 bg-primary/5 p-4">
        <div>
          <div className="text-sm font-semibold">{details.name}</div>
          {details.company && details.company !== details.name ? (
            <div className="text-xs text-muted-foreground">{details.company}</div>
          ) : null}
        </div>

        <div className="grid gap-2 text-sm">
          <Row label="Title" value={details.title} />
          <Row label="Owner" value={details.ownerName} />
          <Row label="Status" value={details.status} />
          <Row label="Mobile" value={details.mobile} />
          <Row label="Phone" value={details.phone} />
          <Row label="Email" value={details.email} />
        </div>

        <div className="flex flex-wrap gap-2">
          {numbers.map((number) => (
            <Button key={number.label} size="sm" className="gap-2" asChild>
              <a href={`tel:${number.value.replace(/[^\d+]/g, "")}`}>
                <Phone className="h-4 w-4" /> Call {number.label.toLowerCase()}
              </a>
            </Button>
          ))}
          {whatsAppUrl ? (
            <Button size="sm" className="gap-2 bg-[#25D366] text-white hover:bg-[#20bd5a]" asChild>
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (!canLogOnLead || !details.leadId) return;
                  void recordWhatsApp({ leadId: details.leadId as never }).catch((error) => {
                    toast.error("WhatsApp activity was not recorded", {
                      description: errorMessage(error, "Failed to record WhatsApp contact."),
                    });
                  });
                }}
                aria-label={`Chat with ${details.name} on WhatsApp`}
              >
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              disabled
              title="Add a valid mobile or phone number to the lead to use WhatsApp."
            >
              <MessageCircle className="h-4 w-4" /> WhatsApp unavailable
            </Button>
          )}
          {!email ? (
            <Button size="sm" variant="outline" className="gap-2" disabled title="The lead has no valid email address.">
              <Mail className="h-4 w-4" /> Email
            </Button>
          ) : canLogOnLead ? (
            <Button size="sm" variant="outline" className="gap-2" onClick={() => setIsEmailOpen(true)}>
              <Mail className="h-4 w-4" /> Email
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="gap-2" asChild>
              <a href={`mailto:${email}`}>
                <Mail className="h-4 w-4" /> Email
              </a>
            </Button>
          )}
          {details.leadId && can("leads") ? (
            <Button size="sm" variant="ghost" className="gap-2" asChild>
              <Link to="/leads" search={{ lead: details.leadId } as never}>
                <ExternalLink className="h-4 w-4" /> Open lead
              </Link>
            </Button>
          ) : null}
        </div>

        {details.archived ? (
          <p className="text-xs text-muted-foreground">
            This lead is archived. Calls, WhatsApp and email still work, but aren't logged on the lead until it's
            restored.
          </p>
        ) : null}
      </div>

      {canLogOnLead && email && details.leadId ? (
        <LeadEmailDialog
          target={{ id: details.leadId, firstName: details.name, company: details.company ?? details.name, email }}
          open={isEmailOpen}
          onOpenChange={setIsEmailOpen}
        />
      ) : null}
    </Section>
  );
}

function Section({ archived = false, children }: { archived?: boolean; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label="Lead details">
      <div className="flex items-center gap-2">
        <div>
          <h3 className="text-sm font-semibold">Lead details</h3>
          <p className="text-xs text-muted-foreground">Who to call about this demo.</p>
        </div>
        {archived ? (
          <Badge variant="outline" className="text-[10px]">
            Archived
          </Badge>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[100px_1fr] sm:items-start">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="break-words text-sm">{value ?? "Not set"}</div>
    </div>
  );
}
