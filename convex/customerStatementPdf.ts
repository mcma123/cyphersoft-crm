// Customer statement PDF (letter, points). One renderer for the browser download and the emailed
// attachment, laid out as: company block, "Statement",
// TO / STATEMENT NO. / DATE / TOTAL DUE, the DATE | DESCRIPTION | AMOUNT | BALANCE table, and the
// ageing footer (Current Due ... 90+ Days Past Due, Amount Due) on the last page.
import { jsPDF } from "jspdf";

import { companyDocumentLines } from "./companyProfile.lib";
import { drawDocumentLogo } from "./documentLogo.lib";
import {
  formatStatementDate,
  formatStatementMoney,
  type CustomerStatementDocument,
} from "./customerStatement.lib";
import { PRODUCT_NAME } from "./brand.lib";

const TEAL = "#00465a";
const GREY = "#8b8f94";
const FILL = "#cddbe0";
const LEFT = 46;
const DESC_X = 143;
const AMOUNT_RIGHT = 416;
const BALANCE_X = 436;
const ROW_HEIGHT = 16;
const LAST_ROW_Y = 650; // rows below this continue on the next page
const FOOTER_Y = 692;

function drawTableHeader(pdf: jsPDF, y: number) {
  pdf.setFillColor(FILL);
  pdf.rect(18, y, 576, 18, "F");
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(TEAL);
  pdf.text("DATE", LEFT + 4, y + 12.5);
  pdf.text("DESCRIPTION", DESC_X, y + 12.5);
  pdf.text("AMOUNT", AMOUNT_RIGHT, y + 12.5, { align: "right" });
  pdf.text("BALANCE", BALANCE_X, y + 12.5);
  return y + 18;
}

function drawRow(pdf: jsPDF, y: number, date: string, description: string[], amount: string, balance: string) {
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9.5);
  pdf.setTextColor(0, 0, 0);
  pdf.text(date, LEFT + 4, y);
  pdf.text(description, DESC_X, y, { lineHeightFactor: 1.2 });
  if (amount) pdf.text(amount, AMOUNT_RIGHT, y, { align: "right" });
  pdf.text(balance, BALANCE_X, y);
}

function drawAgeingFooter(pdf: jsPDF, document: CustomerStatementDocument) {
  const columns: Array<{ x: number; label: [string, string]; value: number }> = [
    { x: LEFT + 4, label: ["Current", "Due"], value: document.ageing.currentZar },
    { x: 137, label: ["1-30 Days", "Past Due"], value: document.ageing.days1To30Zar },
    { x: 222, label: ["31-60 Days", "Past Due"], value: document.ageing.days31To60Zar },
    { x: 307, label: ["61-90 Days", "Past Due"], value: document.ageing.days61To90Zar },
    { x: 396, label: ["90+ Days", "Past Due"], value: document.ageing.days90PlusZar },
  ];
  pdf.setFillColor(FILL);
  pdf.rect(18, FOOTER_Y, 576, 26, "F");
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(TEAL);
  for (const column of columns) {
    pdf.text(column.label[0], column.x, FOOTER_Y + 10);
    pdf.text(column.label[1], column.x, FOOTER_Y + 21);
  }
  pdf.text("Amount", 563, FOOTER_Y + 10, { align: "right" });
  pdf.text("Due", 563, FOOTER_Y + 21, { align: "right" });
  pdf.setTextColor(0, 0, 0);
  pdf.setFontSize(9.5);
  for (const column of columns) pdf.text(formatStatementMoney(column.value), column.x, FOOTER_Y + 40);
  pdf.setFont("helvetica", "bold");
  pdf.text(`ZAR ${formatStatementMoney(document.closingBalanceZar)}`, 563, FOOTER_Y + 40, { align: "right" });
}

/**
 * `logoDataUri`: the company logo (`document.company.logoUrl` fetched into a data URI by the
 * caller, since jsPDF needs the bytes); omitted or null prints no logo.
 */
export function createCustomerStatementPdf(
  document: CustomerStatementDocument,
  options: { logoDataUri?: string | null } = {},
) {
  const company = document.company;
  const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });
  pdf.setProperties({
    title: `Statement ${document.statementNumber ?? ""}`.trim(),
    subject: `Statement for ${document.customer.name}`,
    author: company.name,
    creator: PRODUCT_NAME,
  });

  // Company block (blank details are left out), with the logo on the right.
  drawDocumentLogo(pdf, options.logoDataUri, { right: 566, top: 30, maxWidth: 170, maxHeight: 80 });
  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10.5);
  pdf.text(company.name, LEFT, 48);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9.5);
  companyDocumentLines({ ...company, companyName: company.name })
    .slice(0, 7)
    .forEach((line, index) => pdf.text(line, LEFT, 63 + index * 14));

  pdf.setTextColor(TEAL);
  pdf.setFontSize(20);
  pdf.text("Statement", LEFT, 172);

  // TO (wrapped so a long name/address never runs into the right-hand block).
  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.text("TO", LEFT, 200);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9.5);
  const toLines = [document.customer.contactName, document.customer.name, ...document.customer.addressLines]
    .map((line) => line?.trim())
    .filter((line): line is string => Boolean(line))
    .flatMap((line) => pdf.splitTextToSize(line, 250) as string[]);
  toLines.forEach((line, index) => pdf.text(line, LEFT, 215 + index * 14));

  // STATEMENT NO. / DATE / TOTAL DUE.
  const labels: Array<[string, string]> = [
    ["STATEMENT NO.", document.statementNumber ?? "Preview"],
    ["DATE", formatStatementDate(document.statementDate)],
    ["TOTAL DUE", `ZAR ${formatStatementMoney(document.closingBalanceZar)}`],
  ];
  labels.forEach(([label, value], index) => {
    const y = 200 + index * 14;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(label, 466, y, { align: "right" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.text(value, 470, y);
  });
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.text("ENCLOSED", 466, 242, { align: "right" });

  // Table: Balance Forward, a gap, then the activity in the range.
  let y = drawTableHeader(pdf, Math.max(256, 215 + toLines.length * 14 + 10)) + 15;
  drawRow(
    pdf,
    y,
    formatStatementDate(document.balanceForwardDate),
    ["Balance Forward"],
    "",
    formatStatementMoney(document.openingBalanceZar),
  );
  y += ROW_HEIGHT + 14;
  pdf.setFontSize(9.5);
  for (const row of document.rows) {
    const description = pdf.splitTextToSize(row.description, AMOUNT_RIGHT - DESC_X - 70) as string[];
    const height = ROW_HEIGHT + (description.length - 1) * 11.5;
    if (y + height - ROW_HEIGHT > LAST_ROW_Y) {
      pdf.addPage("letter", "portrait");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);
      pdf.setTextColor(TEAL);
      pdf.text(`${company.name} - Statement ${document.statementNumber ?? ""}`.trim(), 18, 34);
      y = drawTableHeader(pdf, 52) + 15;
    }
    drawRow(
      pdf,
      y,
      formatStatementDate(row.date),
      description,
      formatStatementMoney(row.amountZar),
      formatStatementMoney(row.balanceZar),
    );
    y += height;
  }
  if (!document.rows.length) {
    pdf.setFont("helvetica", "normal");
    pdf.setTextColor(GREY);
    pdf.text("No invoices or payments in this period.", DESC_X, y);
  }

  drawAgeingFooter(pdf, document);

  const pageCount = pdf.getNumberOfPages();
  if (pageCount > 1) {
    for (let page = 1; page <= pageCount; page += 1) {
      pdf.setPage(page);
      pdf.setTextColor(GREY);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      pdf.text(`Page ${page} of ${pageCount}`, 306, 780, { align: "center" });
    }
  }
  return pdf;
}

/** PDF bytes for the email attachment. */
export function createCustomerStatementPdfBytes(
  document: CustomerStatementDocument,
  options: { logoDataUri?: string | null } = {},
) {
  return new Uint8Array(createCustomerStatementPdf(document, options).output("arraybuffer"));
}
