import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { emailLogRecordLink } from "../application/email-report-filters";
import type { EmailLogRow } from "./use-email-reports";

const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Attempt time in the viewer's local time zone. */
export function formatEmailDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateTimeFormat.format(date);
}

export function EmailStatusBadge({ status, className }: { status: "sent" | "failed"; className?: string }) {
  return status === "sent" ? (
    <Badge
      variant="outline"
      className={cn(
        "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300",
        className,
      )}
    >
      Sent
    </Badge>
  ) : (
    <Badge variant="outline" className={cn("border-destructive/30 bg-destructive/10 text-destructive", className)}>
      Failed
    </Badge>
  );
}

/** Linked record label, deep-linked to its module when the record type supports it. */
export function EmailLogRecordLinkView({ row }: { row: Pick<EmailLogRow, "targetType" | "targetId" | "targetLabel"> }) {
  const label = row.targetLabel || row.targetType || "Record";
  const link = emailLogRecordLink(row.targetType, row.targetId);
  const className = "text-primary underline-offset-2 hover:underline";
  const stop = (event: React.MouseEvent) => event.stopPropagation();
  if (!link) return <span>{label}</span>;
  if (link.to === "/leads")
    return (
      <Link to="/leads" search={link.search} className={className} onClick={stop}>
        {label}
      </Link>
    );
  if (link.to === "/deals")
    return (
      <Link to="/deals" search={link.search} className={className} onClick={stop}>
        {label}
      </Link>
    );
  if (link.to === "/contacts")
    return (
      <Link to="/contacts" search={link.search} className={className} onClick={stop}>
        {label}
      </Link>
    );
  if (link.to === "/quotes")
    return (
      <Link to="/quotes" search={link.search} className={className} onClick={stop}>
        {label}
      </Link>
    );
  return (
    <Link to="/organizations" className={className} onClick={stop}>
      {label}
    </Link>
  );
}
