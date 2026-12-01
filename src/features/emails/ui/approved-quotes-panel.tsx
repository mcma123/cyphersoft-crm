import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { FileCheck2, Loader2, Search, Send } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  QuoteEmailDialog,
  type DocumentEmailTarget,
} from "@/features/quotes/ui/quote-email-dialog";
import { api } from "../../../../convex/_generated/api";

const zar = new Intl.NumberFormat("en-ZA", {
  style: "currency",
  currency: "ZAR",
  maximumFractionDigits: 0,
});

function formatSentDate(value: string) {
  return new Date(value).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Emails > Send: quotes approved by a sales manager (opportunity at 50%), each emailed to its
 * customer as a quote PDF through the shared quote email dialog.
 */
export function ApprovedQuotesPanel() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<DocumentEmailTarget | null>(null);
  const quotes = useQuery(api.quotes.listApprovedQuotesForEmail, { search: search || undefined });

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Profiles that cannot email quotes don't see this section.
  if (quotes === null) return null;

  return (
    <Card className="min-w-0 gap-0 overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <FileCheck2 className="h-4 w-4 text-violet-600" />
          <h2 className="text-sm font-semibold">Approved quotes (50%)</h2>
          <Badge variant="secondary">{quotes?.length ?? 0}</Badge>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search quote, organization, or contact"
            className="pl-8"
            aria-label="Search approved quotes"
          />
        </div>
      </div>
      <p className="px-4 pt-3 text-xs text-muted-foreground sm:px-6">
        Quotes approved by a sales manager. Each is sent to its customer with the quote
        PDF attached.
      </p>
      <div className="max-h-[420px] overflow-auto px-2 pb-3 sm:px-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Quote</TableHead>
              <TableHead>Organization</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Last sent</TableHead>
              <TableHead className="w-[1%]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {quotes === undefined ? (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Loading approved quotes…
                </TableCell>
              </TableRow>
            ) : quotes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                  {search ? "No approved quotes match this search." : "No approved quotes are waiting to be sent."}
                </TableCell>
              </TableRow>
            ) : (
              quotes.map((quote) => (
                <TableRow key={quote.id}>
                  <TableCell className="font-medium">{quote.number}</TableCell>
                  <TableCell>{quote.organization}</TableCell>
                  <TableCell>
                    <div>{quote.contactName || "—"}</div>
                    {quote.contactEmail ? (
                      <div className="text-xs text-muted-foreground">{quote.contactEmail}</div>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right">{zar.format(quote.totalZar)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {quote.lastSentAt ? formatSentDate(quote.lastSentAt) : "Not sent"}
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() =>
                        setTarget({
                          kind: "quote",
                          id: quote.id,
                          number: quote.number,
                          organization: quote.organization,
                          recipient: quote.contactEmail,
                        })
                      }
                    >
                      <Send className="h-3.5 w-3.5" />
                      Email
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <QuoteEmailDialog
        target={target}
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      />
    </Card>
  );
}
