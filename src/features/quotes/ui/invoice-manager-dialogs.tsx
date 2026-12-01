import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { formatCurrency } from "@/core/utils/money";
import { api } from "../../../../convex/_generated/api";

// Sales Manager invoice tools (the server enforces Sales Manager only): shipping details on paid
// invoices, reverting a paid invoice to proforma, deleting an invoice, and partial delivery notes.

export type ManagedInvoice = {
  id: string;
  invoiceNumber: string;
  status: string;
  shipDate?: string | null;
  shipVia?: string | null;
  trackingNumber?: string | null;
};

export type InvoiceManagerAction = "shipping" | "revert" | "revertToQuote" | "delete" | "payment";

function todayKey() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}

function units(count: number) {
  return `${count} stock unit${count === 1 ? "" : "s"}`;
}

export function InvoiceManagerDialogs({
  invoice,
  action,
  onClose,
}: {
  invoice: ManagedInvoice | null;
  action: InvoiceManagerAction | null;
  onClose: () => void;
}) {
  const updateShipping = useMutation(api.quotes.updateInvoiceShipping);
  const revertInvoice = useMutation(api.quotes.revertInvoice);
  const revertInvoiceToQuote = useMutation(api.quotes.revertInvoiceToQuote);
  const deleteInvoice = useMutation(api.quotes.deleteInvoice);
  const recordPayment = useMutation(api.quotes.recordInvoicePayment);
  const paymentSummary = useQuery(
    api.quotes.getInvoicePaymentSummary,
    invoice && action === "payment" ? { invoiceId: invoice.id as never } : "skip",
  );
  const [amount, setAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayKey);
  const [paymentNote, setPaymentNote] = useState("");
  const [shipDate, setShipDate] = useState("");
  const [shipVia, setShipVia] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!invoice || action !== "shipping") return;
    setShipDate(invoice.shipDate ?? "");
    setShipVia(invoice.shipVia ?? "");
    setTrackingNumber(invoice.trackingNumber ?? "");
  }, [invoice, action]);

  // Record payment defaults to the remaining balance.
  useEffect(() => {
    if (!invoice || action !== "payment") return;
    setPaymentDate(todayKey());
    setPaymentNote("");
    setAmount("");
  }, [invoice, action]);
  useEffect(() => {
    if (paymentSummary && amount === "") setAmount(paymentSummary.balanceZar.toFixed(2));
    // Only once per open: the balance becomes the starting amount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentSummary]);
  const amountValue = Number(amount);
  const paymentValid =
    Boolean(paymentSummary) &&
    Number.isFinite(amountValue) &&
    amountValue > 0 &&
    amountValue <= (paymentSummary?.balanceZar ?? 0) + 0.004 &&
    Boolean(paymentDate) &&
    paymentDate <= todayKey();

  async function run(work: () => Promise<void>, failure: string) {
    setBusy(true);
    try {
      await work();
      onClose();
    } catch (error) {
      toast.error(failure, { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setBusy(false);
    }
  }

  const close = (open: boolean) => {
    if (!open && !busy) onClose();
  };

  return (
    <>
      <Dialog open={Boolean(invoice) && action === "shipping"} onOpenChange={close}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Shipping details</DialogTitle>
            <DialogDescription>
              Shown at the top of invoice {invoice?.invoiceNumber} (Ship date, Ship via, Tracking#). Leave a
              field empty to remove it.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="invoice-ship-date">Ship date</Label>
              <Input
                id="invoice-ship-date"
                type="date"
                value={shipDate}
                onChange={(event) => setShipDate(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="invoice-ship-via">Ship via</Label>
              <Input
                id="invoice-ship-via"
                value={shipVia}
                maxLength={120}
                onChange={(event) => setShipVia(event.target.value)}
                placeholder="e.g. Courier Guy"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="invoice-tracking">Tracking number</Label>
              <Input
                id="invoice-tracking"
                value={trackingNumber}
                maxLength={120}
                onChange={(event) => setTrackingNumber(event.target.value)}
                placeholder="e.g. ABC123456"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                invoice &&
                void run(async () => {
                  await updateShipping({ invoiceId: invoice.id as never, shipDate, shipVia, trackingNumber });
                  toast.success("Shipping details saved");
                }, "Shipping details not saved")
              }
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(invoice) && action === "revert"} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revert invoice {invoice?.invoiceNumber} to proforma?</AlertDialogTitle>
            <AlertDialogDescription>
              It becomes an unpaid Proforma Invoice again and the deal goes back to 80%. Its recorded
              payments and delivery note are deleted, the delivered stock is returned, and the shipping
              details are cleared.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                if (!invoice) return;
                void run(async () => {
                  const result = await revertInvoice({ invoiceId: invoice.id as never });
                  toast.success("Invoice reverted to proforma", {
                    description: `The deal is back at 80%.${result.restoredUnits ? ` ${units(result.restoredUnits)} returned.` : ""}`,
                  });
                }, "Invoice not reverted");
              }}
            >
              {busy ? "Reverting..." : "Revert invoice"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(invoice) && action === "revertToQuote"} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revert proforma invoice {invoice?.invoiceNumber} to a quote?</AlertDialogTitle>
            <AlertDialogDescription>
              The proforma invoice is removed and the quote it came from becomes an approved quote
              again (it can be converted again later). The deal goes back from 80% to 50%.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                if (!invoice) return;
                void run(async () => {
                  await revertInvoiceToQuote({ invoiceId: invoice.id as never });
                  toast.success("Reverted to quote", {
                    description: "The quote is approved again and the deal is at 50%.",
                  });
                }, "Invoice not reverted to quote");
              }}
            >
              {busy ? "Reverting..." : "Revert to quote"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(invoice) && action === "delete"} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete invoice {invoice?.invoiceNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              The invoice and its delivery note are permanently deleted and any delivered stock is
              returned. The quote it came from becomes an approved quote again (it can be converted
              again) and the deal goes back to 50%. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault();
                if (!invoice) return;
                void run(async () => {
                  const result = await deleteInvoice({ invoiceId: invoice.id as never });
                  toast.success("Invoice deleted", {
                    description: `The quote is approved again and the deal is at 50%.${result.restoredUnits ? ` ${units(result.restoredUnits)} returned.` : ""}`,
                  });
                }, "Invoice not deleted");
              }}
            >
              {busy ? "Deleting..." : "Delete invoice"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={Boolean(invoice) && action === "payment"} onOpenChange={close}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record payment · {invoice?.invoiceNumber}</DialogTitle>
            <DialogDescription>
              A part payment keeps it a Proforma Invoice (Partially paid, deal stays 80%). When the
              payments reach the total it becomes an Invoice and the deal closes at 100%.
            </DialogDescription>
          </DialogHeader>
          {!paymentSummary ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading payments…
            </div>
          ) : (
            <div className="grid gap-3">
              <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-3 text-center text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">Total</div>
                  <div className="font-medium">{formatCurrency(paymentSummary.grandTotalZar)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Paid</div>
                  <div className="font-medium text-emerald-700">{formatCurrency(paymentSummary.paidZar)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Balance</div>
                  <div className="font-medium text-amber-700">{formatCurrency(paymentSummary.balanceZar)}</div>
                </div>
              </div>
              {paymentSummary.payments.length ? (
                <div className="max-h-32 space-y-1 overflow-y-auto text-xs">
                  {paymentSummary.payments.map((payment) => (
                    <div key={String(payment.id)} className="flex justify-between gap-2 rounded bg-muted/40 px-2 py-1">
                      <span>
                        {payment.paymentDate}
                        {payment.note ? ` · ${payment.note}` : ""}
                      </span>
                      <span className="font-medium">{formatCurrency(payment.amountZar)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="invoice-payment-amount">Amount (R)</Label>
                  <Input
                    id="invoice-payment-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={paymentSummary.balanceZar}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="invoice-payment-date">Payment date</Label>
                  <Input
                    id="invoice-payment-date"
                    type="date"
                    max={todayKey()}
                    value={paymentDate}
                    onChange={(event) => setPaymentDate(event.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="invoice-payment-note">Note (optional)</Label>
                <Input
                  id="invoice-payment-note"
                  value={paymentNote}
                  maxLength={300}
                  onChange={(event) => setPaymentNote(event.target.value)}
                  placeholder="e.g. Deposit, EFT reference"
                />
              </div>
              {amount && amountValue > paymentSummary.balanceZar + 0.004 ? (
                <p className="text-xs text-destructive">
                  That is more than the balance of {formatCurrency(paymentSummary.balanceZar)}.
                </p>
              ) : null}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={busy || !paymentValid}
              onClick={() =>
                invoice &&
                void run(async () => {
                  const result = await recordPayment({
                    invoiceId: invoice.id as never,
                    amountZar: Math.round(amountValue * 100) / 100,
                    paymentDate,
                    note: paymentNote,
                  });
                  if (result.status === "Paid") {
                    toast.success("Paid in full", { description: "It is now an Invoice and the deal is 100% (Closed won)." });
                  } else {
                    toast.success("Partially paid", {
                      description: `${formatCurrency(result.balanceZar)} remaining. The deal stays at 80%.`,
                    });
                  }
                }, "Payment not recorded")
              }
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Record payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Partial delivery: tick the invoice lines delivered and how many of each (stock follows). */
export function DeliveryNoteItemsDialog({
  deliveryNoteId,
  onClose,
}: {
  deliveryNoteId: string | null;
  onClose: () => void;
}) {
  const editor = useQuery(
    api.quotes.getDeliveryNoteEditor,
    deliveryNoteId ? { deliveryNoteId: deliveryNoteId as never } : "skip",
  );
  const updateItems = useMutation(api.quotes.updateDeliveryNoteItems);
  // invoiceItemId -> delivered quantity (as typed); absent = not on the note.
  const [selected, setSelected] = useState<Map<string, string> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!deliveryNoteId) setSelected(null);
  }, [deliveryNoteId]);
  useEffect(() => {
    if (editor && selected === null) {
      setSelected(
        new Map(
          editor.lines
            .filter((line) => line.onNote)
            .map((line) => [String(line.invoiceItemId), String(line.deliveredQuantity ?? line.quantity)]),
        ),
      );
    }
  }, [editor, selected]);

  const ticked = selected ?? new Map<string, string>();
  const lines = editor?.lines ?? [];
  const invalidLine = lines.find((line) => {
    const typed = ticked.get(String(line.invoiceItemId));
    if (typed === undefined) return false;
    const quantity = Number(typed);
    return !Number.isInteger(quantity) || quantity < 1 || quantity > line.quantity;
  });

  return (
    <Dialog open={Boolean(deliveryNoteId)} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit delivery note {editor?.deliveryNoteNumber ?? ""}</DialogTitle>
          <DialogDescription>
            Tick the items shipped on this delivery (invoice {editor?.invoiceNumber ?? ""}) and how many of
            each. Fewer than invoiced, or unticked, returns the difference to stock; the invoice amounts
            don&apos;t change.
          </DialogDescription>
        </DialogHeader>
        {!editor ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading items…
          </div>
        ) : (
          <div className="max-h-[50vh] space-y-1 overflow-y-auto rounded-md border p-2">
            {lines.map((line) => {
              const id = String(line.invoiceItemId);
              const typed = ticked.get(id);
              return (
                <div key={id} className="flex items-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-muted/50">
                  <Checkbox
                    checked={typed !== undefined}
                    disabled={busy}
                    aria-label={`Deliver ${line.productName}`}
                    onCheckedChange={(checked) =>
                      setSelected((current) => {
                        const next = new Map(current ?? []);
                        if (checked === true) next.set(id, String(line.deliveredQuantity ?? line.quantity));
                        else next.delete(id);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 truncate" title={line.productName}>
                    {line.productName}
                  </span>
                  {typed !== undefined ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Input
                        type="number"
                        min={1}
                        max={line.quantity}
                        step={1}
                        className="h-8 w-20"
                        aria-label={`Quantity delivered of ${line.productName}`}
                        value={typed}
                        disabled={busy}
                        onChange={(event) =>
                          setSelected((current) => new Map(current ?? []).set(id, event.target.value))
                        }
                      />
                      of {line.quantity}
                    </span>
                  ) : (
                    <span className="text-xs tabular-nums text-muted-foreground">Qty {line.quantity}</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {invalidLine ? (
          <p className="text-xs text-destructive">
            {invalidLine.productName}: enter a whole number from 1 to {invalidLine.quantity}.
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || !editor || ticked.size === 0 || Boolean(invalidLine)}
            onClick={() => {
              if (!deliveryNoteId) return;
              setBusy(true);
              void updateItems({
                deliveryNoteId: deliveryNoteId as never,
                items: Array.from(ticked, ([invoiceItemId, quantity]) => ({
                  invoiceItemId: invoiceItemId as never,
                  quantity: Number(quantity),
                })),
              })
                .then((result) => {
                  const parts = [
                    `${result.lineCount} item${result.lineCount === 1 ? "" : "s"} on the delivery note.`,
                    result.restoredUnits ? `${units(result.restoredUnits)} returned.` : "",
                    result.deductedUnits ? `${units(result.deductedUnits)} deducted.` : "",
                  ];
                  toast.success("Delivery note updated", { description: parts.filter(Boolean).join(" ") });
                  onClose();
                })
                .catch((error) =>
                  toast.error("Delivery note not updated", {
                    description: readableErrorMessage(error, "Please try again."),
                  }),
                )
                .finally(() => setBusy(false));
            }}
          >
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
