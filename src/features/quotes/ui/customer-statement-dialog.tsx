import { useEffect, useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Download, Loader2, Mail } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { api } from "../../../../convex/_generated/api";
import {
  formatStatementDate,
  formatStatementMoney,
  statementFilename,
  type CustomerStatementDocument,
} from "../../../../convex/customerStatement.lib";
import { createCustomerStatementPdf } from "../../../../convex/customerStatementPdf";
import { fetchImageDataUri } from "./document-logo";

// Invoices row menu > Statement (Sales Manager/Admin; the server enforces it). The organization's
// statement for a date range: Balance Forward, invoices (+) and payments (-) with a running
// balance, and the ageing footer. Download or Email issues it with the next ST number.

export type StatementInvoice = { id: string; organization: string };

function todayKey() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}

function monthStart(dateKey: string) {
  return `${dateKey.slice(0, 7)}-01`;
}

function lastMonthRange(dateKey: string) {
  const [year, month] = dateKey.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 2, 1));
  const end = new Date(Date.UTC(year, month - 1, 0));
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

const AGEING_LABELS: Array<[keyof CustomerStatementDocument["ageing"], string]> = [
  ["currentZar", "Current"],
  ["days1To30Zar", "1-30 days"],
  ["days31To60Zar", "31-60 days"],
  ["days61To90Zar", "61-90 days"],
  ["days90PlusZar", "90+ days"],
];

export function CustomerStatementDialog({
  invoice,
  onClose,
}: {
  invoice: StatementInvoice | null;
  onClose: () => void;
}) {
  const today = todayKey();
  const [fromDate, setFromDate] = useState(() => monthStart(today));
  const [toDate, setToDate] = useState(today);
  const [mode, setMode] = useState<"preview" | "email">("preview");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"download" | "email" | null>(null);

  const rangeValid = Boolean(fromDate && toDate) && fromDate <= toDate && toDate <= today;
  const statement = useQuery(
    api.quotes.getCustomerStatementPreview,
    invoice && rangeValid ? { invoiceId: invoice.id as never, fromDate, toDate } : "skip",
  );
  const recipient = useQuery(
    api.quotes.getInvoiceEmailRecipient,
    invoice && mode === "email" ? { invoiceId: invoice.id as never } : "skip",
  );
  const issueStatement = useMutation(api.quotes.issueCustomerStatement);
  const sendStatement = useAction(api.customerStatementEmails.sendCustomerStatementEmail);

  // Fresh dates and email fields each time the dialog opens for an invoice.
  useEffect(() => {
    if (!invoice) return;
    const now = todayKey();
    setFromDate(monthStart(now));
    setToDate(now);
    setMode("preview");
    setTo("");
  }, [invoice]);

  useEffect(() => {
    if (mode === "email" && recipient?.recipientEmail && !to) setTo(`${recipient.recipientEmail}; `);
    // Prefill once per opening, only while To is empty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipient, mode]);

  const defaultMessage = useMemo(() => {
    if (!statement || !invoice) return "";
    return `Good day,\n\nPlease find attached the statement for ${invoice.organization} for ${formatStatementDate(fromDate)} to ${formatStatementDate(toDate)}.\n\nThe balance due is ZAR ${formatStatementMoney(statement.closingBalanceZar)}.\n\nKind regards`;
  }, [statement, invoice, fromDate, toDate]);

  function openEmail() {
    setSubject(`Statement - ${invoice?.organization ?? ""}`);
    setMessage(defaultMessage);
    setMode("email");
  }

  function setRange(from: string, toValue: string) {
    setFromDate(from);
    setToDate(toValue);
  }

  async function download() {
    if (!invoice) return;
    setBusy("download");
    try {
      const document = await issueStatement({ invoiceId: invoice.id as never, fromDate, toDate });
      const logoDataUri = document.company.logoUrl ? await fetchImageDataUri(document.company.logoUrl) : null;
      createCustomerStatementPdf(document, { logoDataUri }).save(statementFilename(document));
      toast.success(`Statement ${document.statementNumber} downloaded`);
    } catch (error) {
      toast.error("Statement not created", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setBusy(null);
    }
  }

  async function email() {
    if (!invoice) return;
    setBusy("email");
    try {
      const result = await sendStatement({
        invoiceId: invoice.id as never,
        fromDate,
        toDate,
        to,
        subject,
        message,
      });
      toast.success(`Statement ${result.statementNumber} emailed`);
      onClose();
    } catch (error) {
      toast.error("Statement not sent", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={!!invoice} onOpenChange={(open) => (!open && !busy ? onClose() : undefined)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Statement · {invoice?.organization}</DialogTitle>
          <DialogDescription>
            What the organization was charged and paid in the period, starting from the balance owed before
            it. Proforma (unpaid) invoices count; cancelled ones don't. Downloading or emailing saves
            the statement with the next statement number.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="statement-from">From</Label>
            <Input
              id="statement-from"
              type="date"
              max={toDate || today}
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="statement-to">To</Label>
            <Input
              id="statement-to"
              type="date"
              max={today}
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setRange(monthStart(today), today)}>
              This month
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const range = lastMonthRange(today);
                setRange(range.from, range.to);
              }}
            >
              Last month
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRange(`${today.slice(0, 4)}-01-01`, today)}>
              Year to date
            </Button>
          </div>
        </div>
        {!rangeValid ? (
          <p className="text-xs text-destructive">
            Choose a start date on or before the end date, and an end date no later than today.
          </p>
        ) : null}

        {rangeValid && !statement ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Building statement…
          </div>
        ) : null}

        {rangeValid && statement ? <StatementPreview statement={statement} /> : null}

        {mode === "email" ? (
          <div className="grid gap-3 rounded-lg border p-3">
            <div className="grid gap-1.5">
              <Label htmlFor="statement-email-to">To</Label>
              <Input
                id="statement-email-to"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                placeholder="accounts@organization.co.za; another@organization.co.za"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="statement-email-subject">Subject</Label>
              <Input
                id="statement-email-subject"
                value={subject}
                maxLength={200}
                onChange={(event) => setSubject(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="statement-email-message">Message</Label>
              <Textarea
                id="statement-email-message"
                rows={6}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              The statement PDF is attached. It is sent from your Emails &gt; Settings sender address.
            </p>
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={!!busy} onClick={onClose}>
            {mode === "email" ? "Cancel" : "Close"}
          </Button>
          {mode === "email" ? (
            <Button
              disabled={!!busy || !statement || !to.trim() || !subject.trim() || !message.trim()}
              onClick={() => void email()}
            >
              {busy === "email" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Mail className="mr-1.5 h-4 w-4" />}
              Send statement
            </Button>
          ) : (
            <>
              <Button variant="outline" disabled={!!busy || !statement} onClick={openEmail}>
                <Mail className="mr-1.5 h-4 w-4" />
                Email
              </Button>
              <Button disabled={!!busy || !statement} onClick={() => void download()}>
                {busy === "download" ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-4 w-4" />
                )}
                Download PDF
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatementPreview({ statement }: { statement: CustomerStatementDocument }) {
  return (
    <div className="grid gap-3 text-sm">
      <div className="flex flex-wrap justify-between gap-3">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="text-xs font-semibold">TO</div>
          {statement.customer.contactName ? <div>{statement.customer.contactName}</div> : null}
          <div>{statement.customer.name}</div>
          {statement.customer.addressLines.map((line, index) => (
            <div key={`${line}-${index}`} className="text-muted-foreground">
              {line}
            </div>
          ))}
        </div>
        <div className="text-right">
          <div className="text-xs text-muted-foreground">Statement date {formatStatementDate(statement.statementDate)}</div>
          <div className="text-xs text-muted-foreground">Total due</div>
          <div className="text-lg font-semibold">ZAR {formatStatementMoney(statement.closingBalanceZar)}</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-[#cddbe0] text-left text-xs text-[#00465a]">
            <tr>
              <th className="px-3 py-1.5 font-normal">DATE</th>
              <th className="px-3 py-1.5 font-normal">DESCRIPTION</th>
              <th className="px-3 py-1.5 text-right font-normal">AMOUNT</th>
              <th className="px-3 py-1.5 text-right font-normal">BALANCE</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b">
              <td className="whitespace-nowrap px-3 py-1.5">{formatStatementDate(statement.balanceForwardDate)}</td>
              <td className="px-3 py-1.5">Balance Forward</td>
              <td />
              <td className="px-3 py-1.5 text-right tabular-nums">{formatStatementMoney(statement.openingBalanceZar)}</td>
            </tr>
            {statement.rows.map((row, index) => (
              <tr key={`${row.date}-${row.description}-${index}`}>
                <td className="whitespace-nowrap px-3 py-1.5">{formatStatementDate(row.date)}</td>
                <td className="px-3 py-1.5">{row.description}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatStatementMoney(row.amountZar)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatStatementMoney(row.balanceZar)}</td>
              </tr>
            ))}
            {!statement.rows.length ? (
              <tr>
                <td colSpan={4} className="px-3 py-3 text-center text-muted-foreground">
                  No invoices or payments in this period.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-md bg-muted/40 p-2 text-xs sm:grid-cols-6">
        {AGEING_LABELS.map(([key, label]) => (
          <div key={key}>
            <div className="text-muted-foreground">{label}</div>
            <div className="tabular-nums">{formatStatementMoney(statement.ageing[key])}</div>
          </div>
        ))}
        <div className="text-right">
          <div className="text-muted-foreground">Amount due</div>
          <div className="font-semibold tabular-nums">ZAR {formatStatementMoney(statement.closingBalanceZar)}</div>
        </div>
      </div>
    </div>
  );
}
