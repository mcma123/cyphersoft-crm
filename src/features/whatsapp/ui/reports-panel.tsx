import { useState } from "react";
import { useQuery } from "convex/react";
import { Download, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import {
  formatWhatsAppNumber,
  WHATSAPP_MESSAGE_STATUSES,
  type WhatsAppMessageStatus,
} from "../../../../convex/whatsapp.lib";
import { WhatsAppBubble } from "./send-panel";

const STATUS_LABEL: Record<WhatsAppMessageStatus, string> = {
  pending: "Pending",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  replied: "Replied",
  failed: "Not sent",
};

const STATUS_STYLE: Record<WhatsAppMessageStatus, string> = {
  pending: "",
  sent: "border-sky-300 text-sky-800 dark:border-sky-700 dark:text-sky-300",
  delivered: "border-emerald-300 text-emerald-800 dark:border-emerald-700 dark:text-emerald-300",
  read: "border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-200",
  replied: "border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-200",
  failed: "border-red-300 text-red-800 dark:border-red-700 dark:text-red-300",
};

const formatDate = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

const RECORD_LINK: Record<string, (id: string) => string> = {
  lead: (id) => `/leads?lead=${id}`,
  deal: (id) => `/deals?deal=${id}`,
  contact: (id) => `/contacts?contact=${id}`,
  organization: () => "/organizations",
};

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** WhatsApp > Reports: counts by status and the message log (admins and managers see everyone's). */
export function WhatsAppReportsPanel() {
  const [days, setDays] = useState("30");
  const [status, setStatus] = useState<WhatsAppMessageStatus | "all">("all");
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search, 300);
  const [openId, setOpenId] = useState<string | null>(null);
  const report = useQuery(api.whatsapp.listMessages, {
    days: Number(days),
    ...(status === "all" ? {} : { status }),
    ...(debounced.trim() ? { search: debounced.trim() } : {}),
    limit: 500,
  });
  const open = report?.messages.find((message) => message.id === openId) ?? null;
  const counts = report?.counts;
  const sentTotal = counts ? counts.sent + counts.delivered + counts.read + counts.replied : 0;
  const tiles = [
    { label: "Sent", value: sentTotal, hint: "" },
    { label: "Delivered", value: counts ? counts.delivered + counts.read + counts.replied : 0, hint: "" },
    { label: "Read", value: counts ? counts.read + counts.replied : 0, hint: "" },
    {
      label: "Replied",
      value: counts?.replied ?? 0,
      hint: counts && sentTotal ? `${Math.round((counts.replied / sentTotal) * 100)}% reply rate` : "",
    },
    { label: "Not sent", value: counts?.failed ?? 0, hint: "" },
  ];

  function exportCsv() {
    if (!report) return;
    const header = ["Date", "Recipient", "Organization / company", "Number", "Template", "Status", "Sent by", "Message", "Reply", "Error"];
    const rows = report.messages.map((message) =>
      [
        message.createdAt,
        message.recipientName,
        message.company,
        `+${message.phone}`,
        message.templateName,
        STATUS_LABEL[message.status],
        message.senderName,
        message.renderedText,
        message.replyText,
        message.errorMessage,
      ]
        .map(csvCell)
        .join(","),
    );
    const blob = new Blob([[header.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `whatsapp-report-last-${days}-days.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((tile) => (
          <Card key={tile.label} className="gap-1 p-4">
            <div className="text-xs text-muted-foreground">{tile.label}</div>
            <div className="text-2xl font-semibold tabular-nums">{counts ? tile.value.toLocaleString() : "—"}</div>
            {tile.hint ? <div className="text-xs text-muted-foreground">{tile.hint}</div> : null}
          </Card>
        ))}
      </div>

      <Card className="gap-0 p-0">
        <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-40" aria-label="Period">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
              <SelectItem value="90">Last 90 days</SelectItem>
              <SelectItem value="365">Last 12 months</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(value) => setStatus(value as WhatsAppMessageStatus | "all")}>
            <SelectTrigger className="w-36" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {WHATSAPP_MESSAGE_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {STATUS_LABEL[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name, organization, number, template"
              className="pl-8"
            />
          </div>
          <Button variant="outline" size="sm" className="gap-1.5" disabled={!report?.messages.length} onClick={exportCsv}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Recipient</TableHead>
                <TableHead className="hidden md:table-cell">Template</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden lg:table-cell">Sent by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report === undefined ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                    Loading…
                  </TableCell>
                </TableRow>
              ) : report.messages.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                    No WhatsApp messages in this period.
                  </TableCell>
                </TableRow>
              ) : (
                report.messages.map((message) => (
                  <TableRow key={message.id} className="cursor-pointer" onClick={() => setOpenId(message.id)}>
                    <TableCell className="whitespace-nowrap text-xs">{formatDate(message.createdAt)}</TableCell>
                    <TableCell className="max-w-0">
                      <div className="truncate font-medium">{message.recipientName || formatWhatsAppNumber(message.phone)}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {message.company ? `${message.company} · ` : ""}
                        {formatWhatsAppNumber(message.phone)}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-xs md:table-cell">{message.templateName}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn("text-xs", STATUS_STYLE[message.status])}
                        title={message.errorMessage ?? undefined}
                      >
                        {STATUS_LABEL[message.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">{message.senderName}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        {report && report.total > report.messages.length ? (
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">
            Showing the newest {report.messages.length} of {report.total}. Narrow the period or search to see others.
          </p>
        ) : null}
      </Card>

      <Sheet open={open !== null} onOpenChange={(value) => !value && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {open ? (
            <>
              <SheetHeader>
                <SheetTitle>{open.recipientName || formatWhatsAppNumber(open.phone)}</SheetTitle>
                <SheetDescription>
                  {formatWhatsAppNumber(open.phone)}
                  {open.company ? ` · ${open.company}` : ""}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-4 px-4 pb-6 text-sm">
                <WhatsAppBubble text={open.renderedText ?? `Template ${open.templateName}`} />
                {open.replyText ? (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-muted-foreground">Reply</div>
                    <div className="whitespace-pre-wrap rounded-lg border bg-muted/40 p-3">{open.replyText}</div>
                  </div>
                ) : null}
                <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-y-1.5 text-xs">
                  <dt className="text-muted-foreground">Status</dt>
                  <dd>{STATUS_LABEL[open.status]}</dd>
                  <dt className="text-muted-foreground">Template</dt>
                  <dd>{open.templateName}</dd>
                  <dt className="text-muted-foreground">Sent</dt>
                  <dd>{formatDate(open.sentAt)}</dd>
                  <dt className="text-muted-foreground">Delivered</dt>
                  <dd>{formatDate(open.deliveredAt)}</dd>
                  <dt className="text-muted-foreground">Read</dt>
                  <dd>{formatDate(open.readAt)}</dd>
                  <dt className="text-muted-foreground">Replied</dt>
                  <dd>{formatDate(open.repliedAt)}</dd>
                  <dt className="text-muted-foreground">Sent by</dt>
                  <dd>{open.senderName}</dd>
                  {open.errorMessage ? (
                    <>
                      <dt className="text-muted-foreground">Error</dt>
                      <dd className="text-destructive">
                        {open.errorMessage}
                        {open.errorCode ? ` (${open.errorCode})` : ""}
                      </dd>
                    </>
                  ) : null}
                </dl>
                <Button asChild size="sm" variant="outline">
                  <a href={RECORD_LINK[open.targetType]?.(open.targetId) ?? "/"}>Open {open.targetType}</a>
                </Button>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
