import { useMemo, useState } from "react";
import { CheckCircle2, Eye, Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/core/utils/money";
import { readableErrorMessage } from "@/lib/archive-error-toast";

export type ConversionQueueRow = {
  id: string;
  quoteNumber: string;
  organization: string;
  total: number;
  requestedAt: string;
  requestedBy: string;
  items: { id: string; productName: string; quantity: number }[];
};

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "data" in error && typeof error.data === "string") {
    return error.data;
  }
  return readableErrorMessage(error, fallback);
}

// Sales Manager/Admin queue of salesperson "Convert to invoice" requests. Approving creates an
// unpaid Approved invoice for the salesperson and raises the deal to 80%; returning sends a note.
export function QuoteConversionQueue({
  rows,
  onView,
  onApprove,
  onReturn,
}: {
  rows: ConversionQueueRow[];
  onView: (quoteId: string) => void;
  onApprove: (quoteIds: string[]) => Promise<{ approved: number; skipped: number }>;
  onReturn: (quoteId: string, note: string) => Promise<unknown>;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState<ConversionQueueRow | null>(null);
  const [note, setNote] = useState("");
  const visibleSelected = useMemo(
    () => rows.filter((row) => selected.has(row.id)).map((row) => row.id),
    [rows, selected],
  );
  const allSelected = rows.length > 0 && visibleSelected.length === rows.length;

  async function approve(quoteIds: string[]) {
    if (!quoteIds.length || busy) return;
    setBusy(true);
    try {
      const result = await onApprove(quoteIds);
      toast.success(
        `${result.approved} invoice${result.approved === 1 ? "" : "s"} approved`,
        {
          description: result.skipped
            ? `${result.skipped} skipped (no longer waiting for approval).`
            : "The salespeople can now see them under Invoices, and their deals moved to 80%.",
        },
      );
      setSelected(new Set());
    } catch (error) {
      toast.error("Approval failed", { description: errorMessage(error, "Failed to approve.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={busy || !visibleSelected.length}
          onClick={() => void approve(visibleSelected)}
        >
          {busy ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="mr-1 h-4 w-4" />
          )}
          Approve selected ({visibleSelected.length})
        </Button>
        <span className="text-xs text-muted-foreground">
          Approving creates the invoice and moves the deal to 80%. Stock is deducted when you mark
          the invoice paid.
        </span>
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all invoice requests"
                  checked={allSelected}
                  disabled={!rows.length || busy}
                  onCheckedChange={(checked) =>
                    setSelected(checked === true ? new Set(rows.map((row) => row.id)) : new Set())
                  }
                />
              </TableHead>
              <TableHead>Quote</TableHead>
              <TableHead>Organization</TableHead>
              <TableHead>Products</TableHead>
              <TableHead>Requested by</TableHead>
              <TableHead>Requested</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((row) => (
                <TableRow key={row.id} data-state={selected.has(row.id) ? "selected" : undefined}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${row.quoteNumber}`}
                      checked={selected.has(row.id)}
                      disabled={busy}
                      onCheckedChange={(checked) =>
                        setSelected((current) => {
                          const next = new Set(current);
                          if (checked === true) next.add(row.id);
                          else next.delete(row.id);
                          return next;
                        })
                      }
                    />
                  </TableCell>
                  <TableCell className="font-medium">{row.quoteNumber}</TableCell>
                  <TableCell>{row.organization}</TableCell>
                  <TableCell className="max-w-64 text-xs text-muted-foreground">
                    {row.items.map((item) => `${item.quantity} × ${item.productName}`).join(", ")}
                  </TableCell>
                  <TableCell className="text-sm">{row.requestedBy}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {new Date(row.requestedAt).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right font-medium">{formatCurrency(row.total)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => onView(row.id)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button size="sm" disabled={busy} onClick={() => void approve([row.id])}>
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setReturning(row);
                          setNote("");
                        }}
                      >
                        <Undo2 className="mr-1 h-4 w-4" />
                        Return
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                  No quotes are waiting to be converted to invoices.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={!!returning} onOpenChange={(open) => (!open && !busy ? setReturning(null) : undefined)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Return invoice request · {returning?.quoteNumber}</DialogTitle>
            <DialogDescription>
              The quote stays a quote and the salesperson sees your note. They can ask again later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="conversion-return-note">Note to the salesperson</Label>
            <Textarea
              id="conversion-return-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Why can't this be invoiced yet?"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setReturning(null)}>
              Cancel
            </Button>
            <Button
              disabled={busy || !note.trim() || !returning}
              onClick={() => {
                if (!returning) return;
                setBusy(true);
                void onReturn(returning.id, note)
                  .then(() => {
                    toast.success("Invoice request returned");
                    setReturning(null);
                  })
                  .catch((error) =>
                    toast.error("Return failed", { description: errorMessage(error, "Failed to return.") }),
                  )
                  .finally(() => setBusy(false));
              }}
            >
              Return request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
