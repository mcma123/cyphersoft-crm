import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const CREATE_NEW = "__new";
const NOT_LINKED = "none";

type OpportunityOption = { id: string; label: string; account: string };

export type QuoteOpportunityTarget = {
  id: string;
  quoteNumber: string;
  organization: string;
  sourceDealId: string | null;
};

export type QuoteOpportunityChoice = { createNew: true } | { sourceDealId: string | null };

const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

// "Create Deal for Quote" pop-up: creates a deal from the quote (default for unlinked quotes), or
// links/changes it to an existing deal. Deals for the quote's own organization are listed first.
export function QuoteOpportunityDialog({
  quote,
  opportunityOptions,
  onClose,
  onSave,
}: {
  quote: QuoteOpportunityTarget | null;
  opportunityOptions: OpportunityOption[];
  onClose: () => void;
  onSave: (quote: QuoteOpportunityTarget, choice: QuoteOpportunityChoice) => Promise<void>;
}) {
  const [value, setValue] = useState(NOT_LINKED);
  const [saving, setSaving] = useState(false);

  const { sameOrganization, others } = useMemo(() => {
    const organization = normalize(quote?.organization ?? "");
    const options = opportunityOptions.map((option) => ({ ...option, id: String(option.id) }));
    return {
      sameOrganization: options.filter((option) => normalize(option.account) === organization),
      others: options.filter((option) => normalize(option.account) !== organization),
    };
  }, [opportunityOptions, quote?.organization]);

  useEffect(() => {
    if (!quote) return;
    setValue(quote.sourceDealId ?? CREATE_NEW);
    // Reset only when a different quote is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.id]);

  return (
    <Dialog open={!!quote} onOpenChange={(open) => (!open && !saving ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {quote?.sourceDealId ? "Change deal" : "Create Deal for Quote"} · {quote?.quoteNumber}
          </DialogTitle>
          <DialogDescription>
            The deal (opportunity) is what Forecast counts. A quote on a deal puts it at 40% until
            the quote is approved, then 50%. The quote's pricing and approval are not changed.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="link-quote-opportunity">Deal</Label>
          <Select value={value} onValueChange={setValue} disabled={saving}>
            <SelectTrigger id="link-quote-opportunity">
              <SelectValue placeholder="Select a deal" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={CREATE_NEW}>+ Create a new deal for {quote?.organization}</SelectItem>
              <SelectItem value={NOT_LINKED}>Not linked</SelectItem>
              {sameOrganization.length ? (
                <SelectGroup>
                  <SelectLabel>Existing deals for {quote?.organization}</SelectLabel>
                  {sameOrganization.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
              <SelectGroup>
                <SelectLabel>Deals for other organizations</SelectLabel>
                {others.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {value === CREATE_NEW ? (
            <p className="text-xs text-muted-foreground">
              Creates a deal named "{quote?.organization} - {quote?.quoteNumber}", owned by the quote's
              owner and valued at the quote total.
            </p>
          ) : null}
          {value === CREATE_NEW && sameOrganization.length ? (
            <p className="text-xs text-amber-700">
              {quote?.organization} already has {sameOrganization.length} deal
              {sameOrganization.length === 1 ? "" : "s"}. Pick it from the list instead to avoid a
              duplicate in Forecast.
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            disabled={saving || !quote}
            onClick={() => {
              if (!quote) return;
              setSaving(true);
              const choice: QuoteOpportunityChoice =
                value === CREATE_NEW
                  ? { createNew: true }
                  : { sourceDealId: value === NOT_LINKED ? null : value };
              void onSave(quote, choice).finally(() => setSaving(false));
            }}
          >
            {saving ? "Saving..." : value === CREATE_NEW ? "Create deal" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
