import * as XLSX from "xlsx";
import type { TeamActivityReport } from "@/features/activity/domain/activity";

export const ACTIVITY_REPORT_HEADER = [
  "Person",
  "Profile",
  "Calls made",
  "Demos booked",
  "Demos completed",
  "System sourced demos",
  "Rep sourced demos",
  "Meetings booked",
  "Meetings completed",
  "Quotes created",
  "Quotes approved",
  "Deals created",
  "Bulk email sent",
  "Email sent",
  "Bulk WhatsApp sent",
  "WhatsApp sent",
] as const;

type NumericKey =
  | "callsMade"
  | "demosBooked"
  | "demosGiven"
  | "systemSourcedDemos"
  | "repSourcedDemos"
  | "meetingsBooked"
  | "meetingsCompleted"
  | "quotesCreated"
  | "quotesApproved"
  | "dealsCreated"
  | "bulkEmailsSent"
  | "emailsSent"
  | "bulkWhatsAppSent"
  | "whatsAppSent";

const NUMERIC_KEYS: NumericKey[] = [
  "callsMade",
  "demosBooked",
  "demosGiven",
  "systemSourcedDemos",
  "repSourcedDemos",
  "meetingsBooked",
  "meetingsCompleted",
  "quotesCreated",
  "quotesApproved",
  "dealsCreated",
  "bulkEmailsSent",
  "emailsSent",
  "bulkWhatsAppSent",
  "whatsAppSent",
];

/** Header and one row per person; a Total row only when there are several people. Pure for tests. */
export function buildActivityReportRows(report: Pick<TeamActivityReport, "rows">) {
  const body = report.rows.map((row) => [
    row.fullName,
    row.profileLabel,
    ...NUMERIC_KEYS.map((key) => row[key]),
  ]);
  const rows: Array<Array<string | number>> = [[...ACTIVITY_REPORT_HEADER], ...body];
  if (report.rows.length > 1) {
    rows.push([
      "Total",
      "",
      ...NUMERIC_KEYS.map((key) => report.rows.reduce((sum, row) => sum + row[key], 0)),
    ]);
  }
  return rows;
}

function fileNamePart(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function activityReportFileName(report: Pick<TeamActivityReport, "range" | "rows">) {
  const person = report.rows.length === 1 ? fileNamePart(report.rows[0].username || report.rows[0].fullName) : "";
  return `activity-report-${person ? `${person}-` : ""}${report.range.dateFrom}-to-${report.range.dateTo}.xlsx`;
}

export function exportActivityReportFile(report: TeamActivityReport) {
  const title = [
    [report.rows.length === 1 ? `Activity report: ${report.rows[0].fullName}` : "Activity report"],
    [`${report.range.dateFrom} to ${report.range.dateTo} (${report.range.timeZone})`],
    [`Generated ${new Date().toLocaleString()}`],
    [],
  ];
  const rows = buildActivityReportRows(report);
  const sheet = XLSX.utils.aoa_to_sheet([...title, ...rows]);
  const headerRow = title.length; // zero-based row index of the header
  const lastRow = headerRow + rows.length - 1;
  const lastFilterRow = report.rows.length > 1 ? lastRow - 1 : lastRow; // keep Total out of the filter
  sheet["!cols"] = [{ wch: 28 }, { wch: 22 }, ...NUMERIC_KEYS.map(() => ({ wch: 16 }))];
  sheet["!autofilter"] = {
    ref: XLSX.utils.encode_range({
      s: { r: headerRow, c: 0 },
      e: { r: lastFilterRow, c: ACTIVITY_REPORT_HEADER.length - 1 },
    }),
  };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Activity");
  XLSX.writeFile(workbook, activityReportFileName(report), { bookType: "xlsx", compression: true });
}
