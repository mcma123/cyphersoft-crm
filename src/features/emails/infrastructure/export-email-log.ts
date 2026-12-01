import * as XLSX from "xlsx";
import type { EmailReportRange } from "../../../../convex/emailLog.lib";

export type EmailLogExportFormat = "csv" | "xlsx";

/** Fields the export needs from a logged email (structurally matches `emailReports` rows). */
export type EmailLogExportRow = {
  attemptedAt: string;
  kindLabel: string;
  status: "sent" | "failed";
  senderName: string;
  senderEmail: string;
  recipientName: string | null;
  recipientEmail: string;
  subject: string | null;
  targetType: string | null;
  targetLabel: string | null;
  errorLabel: string | null;
  errorCode: string | null;
  errorStatus: number | null;
  errorMessage: string | null;
  providerEmailId: string | null;
};

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function buildEmailLogExportRows(rows: readonly EmailLogExportRow[]) {
  return rows.map((row) => ({
    "Date & time": formatDateTime(row.attemptedAt),
    Type: row.kindLabel,
    Status: row.status === "sent" ? "Sent" : "Failed",
    Sender: row.senderName,
    "Sender email": row.senderEmail,
    Recipient: row.recipientName ?? "",
    "Recipient email": row.recipientEmail,
    Subject: row.subject ?? "",
    "Linked record type": row.targetType ?? "",
    "Linked record": row.targetLabel ?? "",
    "Failure reason": row.errorLabel ?? "",
    "Error code": row.errorCode ?? "",
    "Error status": row.errorStatus ?? "",
    "Error message": row.errorMessage ?? "",
    "Provider email ID": row.providerEmailId ?? "",
  }));
}

export function emailLogExportFileName(range: Pick<EmailReportRange, "startDay" | "endDay">, format: EmailLogExportFormat) {
  return `email-report-${range.startDay}-to-${range.endDay}.${format}`;
}

export function exportEmailLogFile(
  rows: readonly EmailLogExportRow[],
  range: Pick<EmailReportRange, "startDay" | "endDay">,
  format: EmailLogExportFormat,
) {
  if (rows.length === 0) throw new Error("There are no emails to export for these filters.");
  const worksheet = XLSX.utils.json_to_sheet(buildEmailLogExportRows(rows));
  worksheet["!cols"] = [
    { wch: 20 },
    { wch: 20 },
    { wch: 8 },
    { wch: 24 },
    { wch: 32 },
    { wch: 24 },
    { wch: 32 },
    { wch: 40 },
    { wch: 14 },
    { wch: 28 },
    { wch: 34 },
    { wch: 24 },
    { wch: 10 },
    { wch: 60 },
    { wch: 38 },
  ];
  worksheet["!autofilter"] = { ref: worksheet["!ref"] ?? "A1:O1" };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Emails");
  XLSX.writeFile(workbook, emailLogExportFileName(range, format), { bookType: format, compression: format === "xlsx" });
}
