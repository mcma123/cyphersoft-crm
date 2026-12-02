import { applyQuoteDocumentPolicy, quoteDocumentBankingLines } from "./quoteDocumentPolicy.lib";
import { companyDocumentLines } from "./companyProfile.lib";
import { companyMonogram, drawDocumentLogo } from "./documentLogo.lib";
import { jsPDF } from "jspdf";
import { singleDiscountPercentLabel } from "./quoteReview.lib";
import { PRODUCT_NAME } from "./brand.lib";

export type EmailDocumentData = {
  kind: "quote" | "invoice" | "deliveryNote";
  title: "Quote" | "Invoice" | "Proforma Invoice" | "Delivery Note";
  number: string;
  legacyReference?: string | null;
  /** Uploaded company logo URL (the PDF takes it as `logoDataUri`); null prints none. */
  logoUrl?: string | null;
  status: string;
  date: string;
  billTo: {
    name: string;
    contactName: string | null;
    website: string | null;
    city: string | null;
    addressLines?: string[];
  };
  shipTo?: {
    name: string;
    addressLines: string[];
  };
  from: {
    companyName: string;
    representative: string;
    website: string;
  };
  items: Array<{
    id: string;
    productName: string;
    date?: string;
    quantity: number;
    unitPriceZar: number;
    lineTotalZar: number;
  }>;
  adjustments: Array<{
    id: string;
    label: string;
    kind: "fee" | "discount";
    amountZar: number;
    percent?: number;
  }>;
  totalZar: number;
  invoiceDetails?: {
    terms: string;
    dueDate: string;
    shipDate?: string | null;
    shipVia?: string | null;
    trackingNumber?: string | null;
    taxRate: number;
    lineSubtotalZar: number;
    discountTotalZar: number;
    subtotalZar: number;
    taxZar: number;
    shippingZar: number;
    grandTotalZar: number;
    paymentZar: number;
    balanceDueZar: number;
    companyLegalName?: string;
    companyAddressLines: string[];
    companyPhone: string;
    companyEmail: string;
    vatNumber: string;
    registrationNumber?: string;
    bankingTerms: string;
  };
  deliveryDetails?: {
    invoiceNumber: string;
    deliveryDate: string;
    companyLegalName?: string;
    companyAddressLines: string[];
    companyPhone: string;
    companyEmail: string;
    vatNumber: string;
    registrationNumber?: string;
  };
  payment: {
    accountName?: string;
    bankName: string;
    branchName: string;
    accountNumber: string;
    reference: string;
  };
};

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 14;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BRAND = "#0F2A4D";
const DARK = "#334155";
const BRAND_TINT = "#C9D3E0";
const INVOICE_TEAL = "#00465a";
const INVOICE_GREY = "#8b8f94";
const INVOICE_RULE = "#aeb8be";
const INVOICE_FILL = "#dbe5e8";
/** Company logo, top right of the letter-size invoice and delivery-note layouts. */
const LETTER_LOGO_BOX = { right: 594, top: 26, maxWidth: 170, maxHeight: 80 };

/** Legal name, address, phone, email, VAT and registration numbers; blank details are left out. */
function documentCompanyLines(
  companyName: string,
  details: {
    companyLegalName?: string;
    companyAddressLines: string[];
    companyPhone: string;
    companyEmail: string;
    vatNumber: string;
    registrationNumber?: string;
  },
) {
  return companyDocumentLines({
    companyName,
    legalName: details.companyLegalName,
    addressLines: details.companyAddressLines,
    phone: details.companyPhone,
    email: details.companyEmail,
    vatNumber: details.vatNumber,
    registrationNumber: details.registrationNumber,
  }).slice(0, 9);
}

function formatCurrency(value: number) {
  return `R ${new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 0 })
    .format(value)
    .replaceAll("\u00a0", " ")}`;
}

function compactLines(lines: Array<string | null | undefined>) {
  return lines.map((line) => line?.trim()).filter((line): line is string => Boolean(line));
}

function formatInvoiceDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function formatInvoiceMoney(value: number) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(value)
    .replaceAll("\u00a0", " ");
}

function drawDeliveryNoteTableHeader(pdf: jsPDF, y: number) {
  pdf.setFillColor(INVOICE_FILL);
  pdf.rect(18, y, 576, 21, "F");
  pdf.setTextColor(INVOICE_TEAL);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text("DATE", 22, y + 14);
  pdf.text("DESCRIPTION", 322, y + 14);
  pdf.text("QTY", 590, y + 14, { align: "right" });
  return y + 21;
}

function drawDeliveryNoteContinuation(pdf: jsPDF, document: EmailDocumentData) {
  pdf.addPage("letter", "portrait");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(INVOICE_TEAL);
  pdf.text(`${document.from.companyName} - Delivery Note ${document.number}`, 18, 34);
  return drawDeliveryNoteTableHeader(pdf, 52);
}

function drawDeliveryNoteDocument(pdf: jsPDF, document: EmailDocumentData, logoDataUri: string | null | undefined) {
  const details = document.deliveryDetails!;
  drawDocumentLogo(pdf, logoDataUri, LETTER_LOGO_BOX);
  const addressLines = document.billTo.addressLines?.length
    ? document.billTo.addressLines
    : compactLines([document.billTo.city]);
  const partyLines = [document.billTo.name, ...addressLines].slice(0, 4);

  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text(document.from.companyName, 18, 43);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  const companyLines = documentCompanyLines(document.from.companyName, details);
  companyLines.forEach((line, index) => pdf.text(line, 18, 57 + index * 12));

  pdf.setTextColor(INVOICE_TEAL);
  pdf.setFontSize(18);
  pdf.text("Delivery Note", 18, 188);
  pdf.setFontSize(9);
  pdf.setTextColor(INVOICE_GREY);
  pdf.text("BILL TO", 18, 209);
  pdf.text("SHIP TO", 234, 209);
  pdf.text("INVOICE", 450, 209);
  pdf.text("DATE", 450, 222);
  pdf.setTextColor(0, 0, 0);
  pdf.setFontSize(9.5);
  // Wrap so a long address stays inside its column; the table starts below it.
  const wrappedPartyLines = partyLines.flatMap((line) => pdf.splitTextToSize(line, 190) as string[]);
  wrappedPartyLines.forEach((line, index) => {
    pdf.text(line, 18, 225 + index * 13);
    pdf.text(line, 234, 225 + index * 13);
  });
  pdf.text(details.invoiceNumber, 515, 209);
  pdf.text(formatInvoiceDate(details.deliveryDate), 515, 222);

  let y = drawDeliveryNoteTableHeader(pdf, Math.max(276, 225 + wrappedPartyLines.length * 13 + 12));
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  for (const item of document.items) {
    const productLines = pdf.splitTextToSize(item.productName, 145) as string[];
    const rowHeight = Math.max(19, productLines.length * 11 + 6);
    if (y + rowHeight > 720) y = drawDeliveryNoteContinuation(pdf, document);
    pdf.setTextColor(0, 0, 0);
    pdf.text(formatInvoiceDate(item.date ?? document.date), 22, y + 13);
    pdf.text(productLines, 149, y + 13, { lineHeightFactor: 1.15 });
    pdf.text(productLines, 322, y + 13, { lineHeightFactor: 1.15 });
    pdf.text(String(item.quantity), 590, y + 13, { align: "right" });
    y += rowHeight;
  }
  pdf.setDrawColor(INVOICE_RULE);
  pdf.setLineDashPattern([2, 2], 0);
  pdf.line(18, y + 4, 594, y + 4);
  pdf.setLineDashPattern([], 0);

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setTextColor(INVOICE_GREY);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(`Page ${page} of ${pageCount}`, 306, 780, { align: "center" });
  }
}

function drawInvoiceTableHeader(pdf: jsPDF, y: number) {
  pdf.setFillColor(INVOICE_FILL);
  pdf.rect(18, y, 576, 21, "F");
  pdf.setTextColor(INVOICE_TEAL);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text("DATE", 22, y + 14);
  pdf.text("DESCRIPTION", 224, y + 14);
  pdf.text("QTY", 441, y + 14, { align: "right" });
  pdf.text("RATE", 498, y + 14, { align: "right" });
  pdf.text("AMOUNT", 590, y + 14, { align: "right" });
  return y + 21;
}

function drawInvoiceContinuation(pdf: jsPDF, document: EmailDocumentData) {
  pdf.addPage("letter", "portrait");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(INVOICE_TEAL);
  const heading = document.kind === "quote" ? "Quote" : document.title;
  pdf.text(`${document.from.companyName} - ${heading} ${document.number}`, 18, 34);
  return drawInvoiceTableHeader(pdf, 52);
}

function invoiceExtraRows(document: { legacyReference?: string | null }) {
  return document.legacyReference ? [{ label: "LEGACY REF", value: document.legacyReference }] : [];
}

/** SHIP DATE / SHIP VIA / TRACKING# rows (own header column when present). */
function invoiceShippingRows(document: {
  invoiceDetails?: { shipDate?: string | null; shipVia?: string | null; trackingNumber?: string | null };
}) {
  const details = document.invoiceDetails;
  const rows: Array<{ label: string; value: string }> = [];
  if (details?.shipDate) rows.push({ label: "SHIP DATE", value: formatInvoiceDate(details.shipDate) });
  if (details?.shipVia) rows.push({ label: "SHIP VIA", value: details.shipVia });
  if (details?.trackingNumber) rows.push({ label: "TRACKING#", value: details.trackingNumber });
  return rows;
}

function drawInvoiceDocument(pdf: jsPDF, document: EmailDocumentData, logoDataUri: string | null | undefined) {
  const details = document.invoiceDetails!;
  drawDocumentLogo(pdf, logoDataUri, LETTER_LOGO_BOX);
  // "Proforma Invoice" until paid, then "Invoice" (document.title from the server).
  const heading = document.kind === "quote" ? "Quote" : document.title;
  const numberLabel = document.kind === "quote" ? "QUOTE" : "INVOICE";
  // Optional rows under DUE DATE: legacy reference, and Ship via / Tracking on paid invoices.
  const extraRows = invoiceExtraRows(document);
  // With shipping details the header has four columns: BILL TO | SHIP TO | shipping | invoice.
  const shippingRows = invoiceShippingRows(document);
  const shipToX = shippingRows.length ? 165 : 234;
  const partyWidth = shippingRows.length ? 135 : 190;
  const addressLines = document.billTo.addressLines?.length
    ? document.billTo.addressLines
    : compactLines([document.billTo.city]);
  const partyLines = [document.billTo.name, ...addressLines].slice(0, 4);
  const shipToLines = document.shipTo
    ? [document.shipTo.name, ...document.shipTo.addressLines]
    : partyLines;
  const bankingLines = quoteDocumentBankingLines(document.payment, details.bankingTerms);
  const accountLines = quoteDocumentBankingLines(document.payment, null);

  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text(document.from.companyName, 18, 43);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  const companyLines = documentCompanyLines(document.from.companyName, details);
  companyLines.forEach((line, index) => pdf.text(line, 18, 57 + index * 12));

  pdf.setTextColor(INVOICE_TEAL);
  pdf.setFontSize(18);
  pdf.text(heading, 18, 188);
  pdf.setFontSize(9);
  pdf.setTextColor(INVOICE_GREY);
  pdf.text("BILL TO", 18, 209);
  pdf.text("SHIP TO", shipToX, 209);
  shippingRows.forEach((row, index) => pdf.text(row.label, 306, 209 + index * 13));
  pdf.text(numberLabel, 450, 209);
  pdf.text("DATE", 450, 222);
  pdf.text("TERMS", 450, 235);
  pdf.text("DUE DATE", 450, 248);
  extraRows.forEach((row, index) => pdf.text(row.label, 450, 261 + index * 13));
  pdf.setTextColor(0, 0, 0);
  pdf.setFontSize(9.5);
  // Always wrap so a long address never runs into the next column.
  const wrappedPartyLines = partyLines.flatMap((line) => pdf.splitTextToSize(line, partyWidth) as string[]);
  wrappedPartyLines.forEach((line, index) => {
    pdf.text(line, 18, 225 + index * 13);
  });
  const wrappedShipToLines = shipToLines.flatMap((line) =>
    pdf.splitTextToSize(line, partyWidth) as string[],
  );
  wrappedShipToLines.forEach((line, index) => pdf.text(line, shipToX, 225 + index * 13));
  shippingRows.forEach((row, index) =>
    pdf.text((pdf.splitTextToSize(row.value, 80) as string[])[0] ?? "", 368, 209 + index * 13),
  );
  pdf.text(document.number, 515, 209);
  pdf.text(formatInvoiceDate(document.date), 515, 222);
  pdf.text(details.terms, 515, 235);
  pdf.text(formatInvoiceDate(details.dueDate), 515, 248);
  extraRows.forEach((row, index) =>
    pdf.text((pdf.splitTextToSize(row.value, 85) as string[])[0] ?? "", 515, 261 + index * 13),
  );

  const tableY = Math.max(
    276 + extraRows.length * 13,
    225 + wrappedShipToLines.length * 13 + 12,
    225 + wrappedPartyLines.length * 13 + 12,
  );
  let y = drawInvoiceTableHeader(pdf, tableY);
  const totalRowCount =
    4 + (details.discountTotalZar > 0 ? 1 : 0) + (details.shippingZar > 0 ? 1 : 0);
  const maxItemsY = 526 - totalRowCount * 18;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  for (const item of document.items) {
    const productLines = pdf.splitTextToSize(item.productName, 105) as string[];
    const rowHeight = Math.max(19, productLines.length * 11 + 6);
    if (y + rowHeight > maxItemsY) y = drawInvoiceContinuation(pdf, document);
    pdf.setTextColor(0, 0, 0);
    pdf.text(formatInvoiceDate(item.date ?? document.date), 22, y + 13);
    pdf.text(productLines, 108, y + 13, { lineHeightFactor: 1.15 });
    pdf.text(productLines, 224, y + 13, { lineHeightFactor: 1.15 });
    pdf.text(String(item.quantity), 441, y + 13, { align: "right" });
    pdf.text(formatInvoiceMoney(item.unitPriceZar), 498, y + 13, { align: "right" });
    pdf.text(formatInvoiceMoney(item.lineTotalZar), 590, y + 13, { align: "right" });
    y += rowHeight;
  }

  pdf.setDrawColor(INVOICE_RULE);
  pdf.setLineDashPattern([2, 2], 0);
  pdf.line(18, y + 4, 594, y + 4);
  pdf.setLineDashPattern([], 0);
  const totalsY = y + 22;
  pdf.setFontSize(8);
  pdf.setTextColor(INVOICE_GREY);
  bankingLines.forEach((line, index) => pdf.text(line, 18, totalsY + index * 10));
  const totalRows: Array<[string, number]> = [
    ["SUBTOTAL", details.lineSubtotalZar],
    ...(details.discountTotalZar > 0
      ? ([[discountRowLabel(document.adjustments), -details.discountTotalZar]] as Array<[string, number]>)
      : []),
    ["TAX", details.taxZar],
    ...(details.shippingZar > 0
      ? ([["SHIPPING", details.shippingZar]] as Array<[string, number]>)
      : []),
    ["TOTAL", details.grandTotalZar],
    ["PAYMENT", details.paymentZar],
  ];
  pdf.setFontSize(10);
  totalRows.forEach(([label, value], index) => {
    const rowY = totalsY + index * 18;
    pdf.setTextColor(INVOICE_GREY);
    pdf.text(label, 298, rowY);
    pdf.setTextColor(0, 0, 0);
    pdf.text(formatInvoiceMoney(value), 590, rowY, { align: "right" });
  });
  const balanceRuleY = totalsY + totalRows.length * 18 - 2;
  pdf.setDrawColor(INVOICE_RULE);
  pdf.setLineDashPattern([2, 2], 0);
  pdf.line(294, balanceRuleY, 594, balanceRuleY);
  pdf.setLineDashPattern([], 0);
  pdf.setTextColor(INVOICE_GREY);
  pdf.text("BALANCE DUE", 298, balanceRuleY + 20);
  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text(`ZAR ${formatInvoiceMoney(details.balanceDueZar)}`, 590, balanceRuleY + 20, {
    align: "right",
  });
  if (document.status === "Paid") {
    pdf.setTextColor("#159a2e");
    pdf.setFontSize(14);
    pdf.text("PAID", 590, balanceRuleY + 40, { align: "right" });
  }

  const taxY = balanceRuleY + 62;
  pdf.setTextColor(INVOICE_TEAL);
  pdf.setFontSize(9);
  pdf.text("TAX SUMMARY", 18, taxY);
  pdf.setFillColor(INVOICE_FILL);
  pdf.rect(18, taxY + 6, 576, 19, "F");
  pdf.text("RATE", 244, taxY + 19, { align: "right" });
  pdf.text("TAX", 418, taxY + 19, { align: "right" });
  pdf.text("NET", 590, taxY + 19, { align: "right" });
  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text(`VAT @ ${Math.round(details.taxRate * 10000) / 100}%`, 244, taxY + 42, {
    align: "right",
  });
  pdf.text(formatInvoiceMoney(details.taxZar), 418, taxY + 42, { align: "right" });
  pdf.text(formatInvoiceMoney(details.subtotalZar), 590, taxY + 42, { align: "right" });
  pdf.text("VAT @ 0%", 244, taxY + 61, { align: "right" });
  pdf.text(formatInvoiceMoney(0), 418, taxY + 61, { align: "right" });
  pdf.text(formatInvoiceMoney(0), 590, taxY + 61, { align: "right" });

  const bankingY = taxY + 76;
  pdf.setFillColor(INVOICE_FILL);
  pdf.rect(18, bankingY, 576, 86, "F");
  pdf.setTextColor(0, 0, 0);
  pdf.setFontSize(9);
  pdf.text("Banking Details", 26, bankingY + 14);
  accountLines.slice(0, 4).forEach((line, index) => pdf.text(line, 26, bankingY + 27 + index * 10));
  if (details.bankingTerms.trim()) pdf.text(`Terms: ${details.bankingTerms.trim()}`, 26, bankingY + 76);
  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setTextColor(INVOICE_GREY);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(`Page ${page} of ${pageCount}`, 306, 780, { align: "center" });
  }
}

function drawHeader(pdf: jsPDF, document: EmailDocumentData) {
  pdf.setFillColor(BRAND);
  pdf.rect(0, 0, PAGE_WIDTH, 64, "F");
  pdf.setDrawColor(255, 255, 255);
  pdf.setLineWidth(2.5);
  pdf.circle(25, 27, 11, "S");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(22);
  pdf.text(companyMonogram(document.from.companyName), 25, 31, { align: "center" });
  pdf.setFontSize(25);
  pdf.text(document.title.toUpperCase(), 42, 25);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(document.status.toUpperCase(), 43, 34, { charSpace: 1.5 });
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  const numberLines = pdf.splitTextToSize(`NO: ${document.number}`, 85) as string[];
  pdf.text(numberLines, PAGE_WIDTH - MARGIN, 22, {
    align: "right",
    lineHeightFactor: 1.15,
  });
  if (document.legacyReference) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(`LEGACY REF: ${document.legacyReference}`, PAGE_WIDTH - MARGIN, 34, {
      align: "right",
    });
  }
}

function drawTableHeader(pdf: jsPDF, y: number) {
  pdf.setFillColor(BRAND);
  pdf.roundedRect(MARGIN, y, CONTENT_WIDTH, 11, 2, 2, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.text("Description", MARGIN + 4, y + 7);
  pdf.text("Qty", 133, y + 7, { align: "center" });
  pdf.text("Price", 163, y + 7, { align: "right" });
  pdf.text("Total", PAGE_WIDTH - MARGIN - 4, y + 7, { align: "right" });
  return y + 11;
}

function addContinuationPage(pdf: jsPDF, document: EmailDocumentData) {
  pdf.addPage();
  pdf.setTextColor(BRAND);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text(`${document.title} ${document.number}`, MARGIN, 16);
  return drawTableHeader(pdf, 23);
}

/**
 * `logoDataUri`: the company logo (`document.logoUrl` read into a data URI by the caller, since
 * jsPDF needs the bytes); omitted or null prints no logo.
 */
export function createEmailDocumentPdf(document: EmailDocumentData, options: { logoDataUri?: string | null } = {}) {
  document = applyQuoteDocumentPolicy(document);
  const pdf =
    document.invoiceDetails || document.deliveryDetails
      ? new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" })
      : new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  pdf.setProperties({
    title: `${document.title} ${document.number}`,
    subject: `${document.title} for ${document.billTo.name}`,
    author: document.from.companyName,
    creator: PRODUCT_NAME,
  });
  if (document.kind === "deliveryNote" && document.deliveryDetails) {
    drawDeliveryNoteDocument(pdf, document, options.logoDataUri);
    return new Uint8Array(pdf.output("arraybuffer"));
  }
  if (document.invoiceDetails) {
    drawInvoiceDocument(pdf, document, options.logoDataUri);
    return new Uint8Array(pdf.output("arraybuffer"));
  }
  drawHeader(pdf, document);

  const billTo = compactLines([
    document.billTo.name,
    document.billTo.contactName,
    document.billTo.website,
    document.billTo.city,
  ]);
  const from = compactLines([
    document.from.companyName,
    `Prepared by ${document.from.representative}`,
    document.from.website,
  ]);

  pdf.setTextColor(BRAND);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text("Bill To:", MARGIN, 79);
  pdf.text("From:", PAGE_WIDTH - MARGIN, 79, { align: "right" });
  pdf.setTextColor(DARK);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10.5);
  billTo.forEach((line, index) => pdf.text(line, MARGIN, 89 + index * 6));
  from.forEach((line, index) =>
    pdf.text(line, PAGE_WIDTH - MARGIN, 89 + index * 6, { align: "right" }),
  );

  let y = 94 + Math.max(billTo.length, from.length, 1) * 6;
  pdf.setFont("helvetica", "bold");
  pdf.setTextColor(BRAND);
  pdf.text("Date:", MARGIN, y);
  pdf.setFont("helvetica", "normal");
  pdf.setTextColor(DARK);
  pdf.text(document.date, MARGIN + 14, y);
  y = drawTableHeader(pdf, y + 10);

  for (const item of document.items) {
    const descriptionLines = pdf.splitTextToSize(item.productName, 96) as string[];
    const rowHeight = Math.max(12, descriptionLines.length * 5 + 5);
    if (y + rowHeight > PAGE_HEIGHT - 28) {
      y = addContinuationPage(pdf, document);
    }
    pdf.setDrawColor(BRAND_TINT);
    pdf.rect(MARGIN, y, CONTENT_WIDTH, rowHeight, "S");
    pdf.setTextColor(DARK);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.text(descriptionLines, MARGIN + 4, y + 7, { lineHeightFactor: 1.15 });
    pdf.text(String(item.quantity), 133, y + 7, { align: "center" });
    pdf.text(formatCurrency(item.unitPriceZar), 163, y + 7, { align: "right" });
    pdf.text(formatCurrency(item.lineTotalZar), PAGE_WIDTH - MARGIN - 4, y + 7, {
      align: "right",
    });
    y += rowHeight;
  }

  if (y + 67 > PAGE_HEIGHT - MARGIN) {
    pdf.addPage();
    y = MARGIN;
  } else {
    y += 8;
  }
  pdf.setFillColor(BRAND);
  pdf.roundedRect(104, y, 92, 14, 2, 2, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("Sub Total", 110, y + 9);
  pdf.text(formatCurrency(document.totalZar), 190, y + 9, { align: "right" });

  y += 25;
  pdf.setTextColor(BRAND);
  pdf.text("Banking Details", MARGIN, y);
  pdf.setTextColor(DARK);
  pdf.setFontSize(9.5);
  const paymentRows = [
    ["Name:", document.payment.accountName ?? ""],
    ["Bank:", document.payment.bankName],
    ["Branch:", document.payment.branchName],
    ["Account No:", document.payment.accountNumber],
    ["Reference:", document.payment.reference],
  ].filter(([, value]) => value.trim() !== "");
  paymentRows.forEach(([label, value], index) => {
    const rowY = y + 7 + index * 5.5;
    pdf.setFont("helvetica", "bold");
    pdf.text(label, MARGIN, rowY);
    pdf.setFont("helvetica", "normal");
    pdf.text(value, MARGIN + 25, rowY);
  });

  return new Uint8Array(pdf.output("arraybuffer"));
}

/** "DISCOUNT (5%)" when the only discount is one percentage, else "DISCOUNT". */
function discountRowLabel(adjustments: Array<{ kind: "fee" | "discount"; amountZar: number; percent?: number }> | undefined) {
  const percent = singleDiscountPercentLabel(adjustments as never);
  return percent ? `DISCOUNT (${percent})` : "DISCOUNT";
}
