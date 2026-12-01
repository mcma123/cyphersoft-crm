import { ArrowRight, FileText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency } from "@/core/utils/money";
import type { DealQuoteLink } from "@/features/deals/application/deal-quote-links";

export function DealQuotePickerDialog({
  dealName,
  quotes,
  open,
  onOpenChange,
  onSelect,
}: {
  dealName: string;
  quotes: readonly DealQuoteLink[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (quote: DealQuoteLink) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Select a quote</DialogTitle>
          <DialogDescription>
            {dealName} has {quotes.length} linked quotes. Choose the document you want to view.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
          {quotes.map((quote) => (
            <Button
              key={quote.id}
              type="button"
              variant="outline"
              className="h-auto w-full justify-start gap-3 p-4 text-left"
              onClick={() => onSelect(quote)}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <FileText className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{quote.quoteNumber}</span>
                  <Badge variant="outline">{quote.status}</Badge>
                </span>
                <span className="mt-1 block truncate text-xs text-muted-foreground">
                  {quote.date} · {quote.organization}
                </span>
              </span>
              <span className="shrink-0 font-semibold">{formatCurrency(quote.total)}</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
