import { applyQuoteDocumentPolicy, quoteDocumentBankingLines } from "../../../../convex/quoteDocumentPolicy.lib";
import { companyDocumentLines } from "../../../../convex/companyProfile.lib";
import { companyMonogram } from "../../../../convex/documentLogo.lib";
import { formatCurrency } from "@/core/utils/money";
import { singleDiscountPercentLabel } from "../../../../convex/quoteReview.lib";

export type QuoteDocumentData = {
  kind: "quote" | "invoice" | "deliveryNote";
  title: "Quote" | "Invoice" | "Proforma Invoice" | "Delivery Note";
  number: string;
  legacyReference?: string | null;
  /** Uploaded company logo (Company Profile); null or missing shows none. */
  logoUrl?: string | null;
  status: string;
  date: string;
  organizationName: string;
  ownerName: string;
  website: string;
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

function compactLines(lines: Array<string | null | undefined>) {
  return lines.map((line) => line?.trim()).filter((line): line is string => !!line);
}

type CompanyDetails = NonNullable<QuoteDocumentData["invoiceDetails"] | QuoteDocumentData["deliveryDetails"]>;

/** Legal name, address, phone, email, VAT and registration numbers; blank details are left out. */
function documentCompanyLines(companyName: string, details: CompanyDetails) {
  return companyDocumentLines({
    companyName,
    legalName: details.companyLegalName,
    addressLines: details.companyAddressLines,
    phone: details.companyPhone,
    email: details.companyEmail,
    vatNumber: details.vatNumber,
    registrationNumber: details.registrationNumber,
  });
}

/** Company name and details on the left, the uploaded logo (if any) on the right. */
function CompanyHeader({ document, details }: { document: QuoteDocumentData; details: CompanyDetails }) {
  return (
    <div className="flex min-h-[128px] justify-between gap-6">
      <div className="leading-[1.55]">
        <div className="mb-1 text-[16px] font-bold">{document.from.companyName}</div>
        {documentCompanyLines(document.from.companyName, details).map((line, index) => (
          <div key={`${line}-${index}`}>{line}</div>
        ))}
      </div>
      {document.logoUrl ? (
        <img
          src={document.logoUrl}
          alt={`${document.from.companyName} logo`}
          className="max-h-[107px] max-w-[227px] self-start object-contain"
        />
      ) : null}
    </div>
  );
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function QuoteDocumentPreview({ document }: { document: QuoteDocumentData }) {
  document = applyQuoteDocumentPolicy(document);
  if (document.kind === "deliveryNote" && document.deliveryDetails) {
    return <DeliveryNoteDocumentPreview document={document} />;
  }
  if (document.invoiceDetails) {
    return <InvoiceDocumentPreview document={document} />;
  }

  const billToLines = compactLines([
    document.billTo.name,
    document.billTo.contactName,
    document.billTo.website,
    document.billTo.city,
  ]);
  const fromLines = compactLines([
    document.from.companyName,
    `Prepared by ${document.from.representative}`,
    document.from.website,
  ]);

  return (
    <div className="mx-auto w-full max-w-[960px] overflow-hidden rounded-[32px] border border-slate-200 bg-white shadow-lg">
      <div className="relative overflow-hidden bg-[linear-gradient(135deg,#0F2A4D_0%,#0D2546_45%,#0A1F3C_100%)] px-10 pb-24 pt-10 text-white">
        <div className="absolute inset-x-0 -top-8 h-20 rotate-[-3deg] bg-white/18" />
        <div className="relative flex items-start justify-between gap-6">
          <div className="flex items-center gap-5">
            {document.logoUrl ? (
              <img
                src={document.logoUrl}
                alt={`${document.from.companyName} logo`}
                className="max-h-20 max-w-40 rounded-md bg-white object-contain p-1"
              />
            ) : (
              <div className="flex h-18 w-18 items-center justify-center rounded-full border-[10px] border-white text-4xl font-bold leading-none">
                {companyMonogram(document.from.companyName)}
              </div>
            )}
            <div>
              <div className="text-5xl font-black uppercase tracking-[0.18em]">
                {document.title}
              </div>
              <div className="mt-2 text-sm uppercase tracking-[0.35em] text-white/80">
                {document.status}
              </div>
            </div>
          </div>
          <div className="pt-4 text-right text-xl font-semibold uppercase tracking-[0.08em]">
            No: {document.number}
          </div>
        </div>
        <div className="absolute inset-x-0 -bottom-14 h-28 rounded-t-[100%] bg-white" />
      </div>

      <div className="space-y-10 px-12 pb-12 pt-8">
        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <div className="text-2xl font-bold text-primary">Bill To:</div>
            <div className="mt-4 space-y-1 text-lg text-slate-700">
              {billToLines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </div>
          <div className="text-left md:text-right">
            <div className="text-2xl font-bold text-primary">From:</div>
            <div className="mt-4 space-y-1 text-lg text-slate-700">
              {fromLines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </div>
        </div>

        <div className="text-xl text-slate-700">
          <span className="font-bold text-primary">Date:</span> {document.date}
        </div>

        <div className="overflow-hidden rounded-[24px] border border-slate-200">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-primary text-white">
                <th className="px-5 py-4 text-left text-lg font-semibold">Description</th>
                <th className="px-4 py-4 text-center text-lg font-semibold">Qty</th>
                <th className="px-4 py-4 text-right text-lg font-semibold">Price</th>
                <th className="px-4 py-4 text-right text-lg font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {document.items.map((item) => (
                <tr key={item.id} className="border-t border-slate-200 text-slate-700">
                  <td className="px-5 py-4 text-base">{item.productName}</td>
                  <td className="px-4 py-4 text-center text-base">{item.quantity}</td>
                  <td className="px-4 py-4 text-right text-base">
                    {formatCurrency(item.unitPriceZar)}
                  </td>
                  <td className="px-4 py-4 text-right text-base">
                    {formatCurrency(item.lineTotalZar)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end">
          <div className="grid min-w-[320px] grid-cols-[1fr_auto] overflow-hidden rounded-xl bg-primary text-white">
            <div className="px-6 py-4 text-xl font-semibold">Sub Total</div>
            <div className="px-6 py-4 text-right text-xl font-semibold">
              {formatCurrency(document.totalZar)}
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div>
            <div className="text-xl font-bold text-primary">Note:</div>
            <div className="mt-3 space-y-3 text-sm text-slate-400">
              <div className="h-px w-72 bg-slate-300" />
              <div className="h-px w-72 bg-slate-300" />
              <div className="h-px w-72 bg-slate-300" />
            </div>
          </div>

          <div>
            <div className="text-xl font-bold text-primary">Banking Details</div>
            <div className="mt-4 grid gap-x-6 gap-y-2 text-lg text-slate-700 md:grid-cols-[auto_1fr]">
              {simplePaymentRows(document).map(([label, value]) => (
                <div key={label} className="contents">
                  <div className="font-semibold">{label}</div>
                  <div>{value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeliveryNoteDocumentPreview({ document }: { document: QuoteDocumentData }) {
  const details = document.deliveryDetails!;
  const addressLines = document.billTo.addressLines?.length
    ? document.billTo.addressLines
    : compactLines([document.billTo.city]);
  const partyLines = [document.billTo.name, ...addressLines];

  return (
    <div className="mx-auto aspect-[8.5/11] w-full max-w-[816px] overflow-hidden border bg-white font-sans text-[12px] text-black shadow-lg">
      <div className="flex h-full flex-col px-6 pb-4 pt-9">
        <CompanyHeader document={document} details={details} />

        <div className="mt-9 text-[20px] text-[#00465a]">Delivery Note</div>
        <div className="mt-4 grid grid-cols-[1fr_1fr_1.15fr] gap-12">
          <InvoicePartyBlock title="BILL TO" lines={partyLines} />
          <InvoicePartyBlock title="SHIP TO" lines={partyLines} />
          <div className="grid grid-cols-[auto_1fr] content-start gap-x-8 gap-y-1 text-[12px]">
            <div className="text-[#8b8f94]">INVOICE</div>
            <div>{details.invoiceNumber}</div>
            <div className="text-[#8b8f94]">DATE</div>
            <div>{formatInvoiceDate(details.deliveryDate)}</div>
          </div>
        </div>

        <table className="mt-5 w-full table-fixed border-collapse text-[12px]">
          <colgroup>
            <col className="w-[22%]" />
            <col className="w-[30%]" />
            <col className="w-[36%]" />
            <col className="w-[12%]" />
          </colgroup>
          <thead className="bg-[#d5e0e4] text-[#00465a]">
            <tr>
              <th className="px-2 py-2 text-left font-normal">DATE</th>
              <th className="px-2 py-2" />
              <th className="px-2 py-2 text-left font-normal">DESCRIPTION</th>
              <th className="px-2 py-2 text-right font-normal">QTY</th>
            </tr>
          </thead>
          <tbody>
            {document.items.map((item) => (
              <tr key={item.id}>
                <td className="px-2 py-2">{formatInvoiceDate(item.date ?? document.date)}</td>
                <td className="px-2 py-2">{item.productName}</td>
                <td className="px-2 py-2">{item.productName}</td>
                <td className="px-2 py-2 text-right">{item.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="border-t border-dashed border-[#aeb8be]" />
        <div className="mt-auto text-center text-[10px] text-[#8b8f94]">Page 1 of 1</div>
      </div>
    </div>
  );
}

function InvoiceDocumentPreview({ document }: { document: QuoteDocumentData }) {
  const details = document.invoiceDetails!;
  // "Proforma Invoice" until paid, then "Invoice" (document.title from the server).
  const heading = document.kind === "quote" ? "Quote" : document.title;
  const numberLabel = document.kind === "quote" ? "QUOTE" : "INVOICE";
  const addressLines = document.billTo.addressLines?.length
    ? document.billTo.addressLines
    : compactLines([document.billTo.city]);
  const partyLines = [document.billTo.name, ...addressLines];
  const shipToLines = document.shipTo
    ? [document.shipTo.name, ...document.shipTo.addressLines]
    : partyLines;
  const bankingLines = quoteDocumentBankingLines(document.payment, details.bankingTerms);
  const accountLines = quoteDocumentBankingLines(document.payment, null);
  const shippingRows = [
    details.shipDate ? { label: "SHIP DATE", value: formatInvoiceDate(details.shipDate) } : null,
    details.shipVia ? { label: "SHIP VIA", value: details.shipVia } : null,
    details.trackingNumber ? { label: "TRACKING#", value: details.trackingNumber } : null,
  ].filter((row): row is { label: string; value: string } => row !== null);

  return (
    <div className="mx-auto min-h-[1056px] w-full max-w-[816px] overflow-hidden border bg-white font-sans text-[12px] text-black shadow-lg">
      <div className="flex min-h-[1056px] flex-col px-6 pb-4 pt-9">
        <CompanyHeader document={document} details={details} />

        <div className="mt-9 text-[20px] text-[#00465a]">{heading}</div>
        <div
          className={
            shippingRows.length
              ? "mt-4 grid grid-cols-[1fr_1fr_auto_auto] gap-8"
              : "mt-4 grid grid-cols-[1fr_1fr_1.15fr] gap-12"
          }
        >
          <InvoicePartyBlock title="BILL TO" lines={partyLines} />
          <InvoicePartyBlock title="SHIP TO" lines={shipToLines} />
          {shippingRows.length ? (
            // SHIP DATE / SHIP VIA / TRACKING# column (partially paid or paid invoices).
            <div className="grid grid-cols-[auto_1fr] content-start gap-x-6 gap-y-1 text-[12px]">
              {shippingRows.map((row) => (
                <div key={row.label} className="contents">
                  <div className="text-[#8b8f94]">{row.label}</div>
                  <div className="break-words">{row.value}</div>
                </div>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-[auto_1fr] content-start gap-x-8 gap-y-1 text-[12px]">
            <div className="text-[#8b8f94]">{numberLabel}</div>
            <div>{document.number}</div>
            {document.legacyReference ? (
              <>
                <div className="text-[#8b8f94]">LEGACY REF</div>
                <div>{document.legacyReference}</div>
              </>
            ) : null}
            <div className="text-[#8b8f94]">DATE</div>
            <div>{formatInvoiceDate(document.date)}</div>
            <div className="text-[#8b8f94]">TERMS</div>
            <div>{details.terms}</div>
            <div className="text-[#8b8f94]">DUE DATE</div>
            <div>{formatInvoiceDate(details.dueDate)}</div>
          </div>
        </div>

        <table className="mt-5 w-full table-fixed border-collapse text-[12px]">
          <colgroup>
            <col className="w-[15%]" />
            <col className="w-[20%]" />
            <col className="w-[31%]" />
            <col className="w-[8%]" />
            <col className="w-[13%]" />
            <col className="w-[13%]" />
          </colgroup>
          <thead className="bg-[#d5e0e4] text-[#00465a]">
            <tr>
              <th className="px-2 py-2 text-left font-normal">DATE</th>
              <th className="px-2 py-2" />
              <th className="px-2 py-2 text-left font-normal">DESCRIPTION</th>
              <th className="px-2 py-2 text-right font-normal">QTY</th>
              <th className="px-2 py-2 text-right font-normal">RATE</th>
              <th className="px-2 py-2 text-right font-normal">AMOUNT</th>
            </tr>
          </thead>
          <tbody>
            {document.items.map((item) => (
              <tr key={item.id}>
                <td className="px-2 py-2">{formatInvoiceDate(item.date ?? document.date)}</td>
                <td className="px-2 py-2">{item.productName}</td>
                <td className="px-2 py-2">{item.productName}</td>
                <td className="px-2 py-2 text-right">{item.quantity}</td>
                <td className="px-2 py-2 text-right">{formatInvoiceMoney(item.unitPriceZar)}</td>
                <td className="px-2 py-2 text-right">{formatInvoiceMoney(item.lineTotalZar)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="grid grid-cols-[1fr_1.05fr] gap-14 border-t border-dashed border-[#aeb8be] pt-4">
          <div className="whitespace-pre-line text-[10px] leading-[1.45] text-[#8b8f94]">
            {bankingLines.join("\n")}
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-3 text-[13px]">
            <InvoiceTotal label="SUBTOTAL" value={details.lineSubtotalZar} />
            {details.discountTotalZar > 0 ? (
              <InvoiceTotal label={discountRowLabel(document.adjustments)} value={-details.discountTotalZar} />
            ) : null}
            <InvoiceTotal
              label={`TAX (${Math.round(details.taxRate * 10000) / 100}%)`}
              value={details.taxZar}
            />
            {details.shippingZar > 0 ? (
              <InvoiceTotal label="SHIPPING" value={details.shippingZar} />
            ) : null}
            <InvoiceTotal label="TOTAL" value={details.grandTotalZar} />
            <InvoiceTotal label="PAYMENT" value={details.paymentZar} />
            <div className="col-span-2 border-t border-dashed border-[#aeb8be]" />
            <div className="text-[#8b8f94]">BALANCE DUE</div>
            <div className="text-right text-[18px] font-bold">
              ZAR {formatInvoiceMoney(details.balanceDueZar)}
            </div>
            {document.status === "Paid" ? (
              <div className="col-span-2 text-right text-[18px] font-bold text-[#159a2e]">PAID</div>
            ) : null}
          </div>
        </div>

        <div className="mt-1 text-[11px] font-bold text-[#00465a]">TAX SUMMARY</div>
        <div className="mt-1 grid grid-cols-3 bg-[#dfe7ea] px-2 py-2 text-right text-[11px] font-bold text-[#00465a]">
          <div>RATE</div>
          <div>TAX</div>
          <div>NET</div>
        </div>
        <div className="grid grid-cols-3 gap-y-2 px-2 py-2 text-right text-[12px]">
          <div>VAT @ {Math.round(details.taxRate * 100)}%</div>
          <div>{formatInvoiceMoney(details.taxZar)}</div>
          <div>{formatInvoiceMoney(details.subtotalZar)}</div>
          <div>VAT @ 0%</div>
          <div>{formatInvoiceMoney(0)}</div>
          <div>{formatInvoiceMoney(0)}</div>
        </div>

        <div className="mt-2 bg-[#dfe7ea] p-3 text-[11px] leading-[1.35]">
          <div>Banking Details</div>
          {accountLines.slice(0, 4).map((line) => (
            <div key={line}>{line}</div>
          ))}
          {details.bankingTerms.trim() ? <div className="mt-3">Terms: {details.bankingTerms.trim()}</div> : null}
        </div>
        <div className="mt-auto text-center text-[10px] text-[#8b8f94]">Page 1 of 1</div>
      </div>
    </div>
  );
}

function InvoicePartyBlock({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[12px] text-[#8b8f94]">{title}</div>
      <div className="space-y-0.5 text-[12px] [overflow-wrap:anywhere]">
        {lines.map((line, index) => (
          <div key={`${line}-${index}`}>{line}</div>
        ))}
      </div>
    </div>
  );
}

function InvoiceTotal({ label, value }: { label: string; value: number }) {
  return (
    <>
      <div className="text-[#8b8f94]">{label}</div>
      <div className="text-right">{formatInvoiceMoney(value)}</div>
    </>
  );
}

export function buildQuoteDocumentHtml(document: QuoteDocumentData) {
  document = applyQuoteDocumentPolicy(document);
  const billToLines = compactLines([
    document.billTo.name,
    document.billTo.contactName,
    document.billTo.website,
    document.billTo.city,
  ]);
  const fromLines = compactLines([
    document.from.companyName,
    `Prepared by ${document.from.representative}`,
    document.from.website,
  ]);

  const itemRows = document.items
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.productName)}</td>
          <td class="qty">${item.quantity}</td>
          <td class="money">${escapeHtml(formatCurrency(item.unitPriceZar))}</td>
          <td class="money">${escapeHtml(formatCurrency(item.lineTotalZar))}</td>
        </tr>
      `,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(document.title)} ${escapeHtml(document.number)}</title>
    <style>
      @page { size: A4; margin: 10mm; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        background: #f4f4f5;
        color: #1f2937;
        font-family: Arial, Helvetica, sans-serif;
      }
      .page {
        width: 190mm;
        min-height: 277mm;
        margin: 0 auto;
        overflow: hidden;
        border: 1px solid #C9D3E0;
        border-radius: 18px;
        background: #fff;
      }
      .hero {
        position: relative;
        overflow: hidden;
        padding: 26mm 14mm 26mm;
        color: white;
        background: linear-gradient(135deg, #0F2A4D 0%, #0D2546 45%, #0A1F3C 100%);
      }
      .hero::before {
        content: "";
        position: absolute;
        left: -10mm;
        right: -10mm;
        top: -7mm;
        height: 18mm;
        background: rgba(255,255,255,0.16);
        transform: rotate(-3deg);
      }
      .hero::after {
        content: "";
        position: absolute;
        left: -8mm;
        right: -8mm;
        bottom: -18mm;
        height: 34mm;
        background: white;
        border-radius: 100% 100% 0 0;
      }
      .hero-row {
        position: relative;
        display: flex;
        justify-content: space-between;
        gap: 10mm;
        align-items: flex-start;
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 6mm;
      }
      .logo {
        width: 22mm;
        height: 22mm;
        border: 3.5mm solid white;
        border-radius: 999px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 14mm;
        font-weight: 700;
        line-height: 1;
      }
      .logo-image {
        max-width: 40mm;
        max-height: 22mm;
        object-fit: contain;
        background: white;
        border-radius: 3mm;
        padding: 1mm;
      }
      .title {
        font-size: 20mm;
        font-weight: 900;
        letter-spacing: 0.14em;
        text-transform: uppercase;
      }
      .status {
        margin-top: 3mm;
        font-size: 4mm;
        opacity: 0.82;
        letter-spacing: 0.3em;
        text-transform: uppercase;
      }
      .number {
        padding-top: 4mm;
        font-size: 7mm;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .content {
        padding: 10mm 12mm 12mm;
      }
      .party-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10mm;
      }
      .heading {
        font-size: 9mm;
        font-weight: 800;
        color: #0F2A4D;
        margin-bottom: 4mm;
      }
      .party-lines {
        font-size: 6.3mm;
        line-height: 1.45;
      }
      .date {
        margin-top: 8mm;
        font-size: 6.6mm;
      }
      .date strong {
        color: #0F2A4D;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 10mm;
        overflow: hidden;
        border: 1px solid #C9D3E0;
        border-radius: 8px;
      }
      th {
        background: #0F2A4D;
        color: white;
        text-align: left;
        padding: 4mm;
        font-size: 6mm;
      }
      th.qty, td.qty { text-align: center; width: 14%; }
      th.money, td.money { text-align: right; width: 24%; }
      td {
        padding: 4mm;
        border-top: 1px solid #C9D3E0;
        font-size: 5.3mm;
      }
      .subtotal {
        margin-top: 8mm;
        margin-left: auto;
        width: 80mm;
        display: grid;
        grid-template-columns: 1fr auto;
        background: #0F2A4D;
        color: white;
        border-radius: 8px;
        overflow: hidden;
      }
      .subtotal div {
        padding: 4mm 5mm;
        font-size: 6.6mm;
        font-weight: 700;
      }
      .note {
        margin-top: 9mm;
      }
      .note-lines {
        margin-top: 4mm;
      }
      .note-line {
        width: 70mm;
        height: 0;
        margin-bottom: 5mm;
        border-bottom: 1px solid #cbd5e1;
      }
      .payment {
        margin-top: 10mm;
      }
      .payment-grid {
        margin-top: 4mm;
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 3mm 8mm;
        font-size: 6mm;
      }
      .payment-grid strong {
        color: #111827;
      }
      .right {
        text-align: right;
      }
      @media print {
        body { background: white; }
        .page { border: none; width: auto; min-height: auto; }
      }
    </style>
  </head>
  <body>
    <div class="page">
      <div class="hero">
        <div class="hero-row">
          <div class="brand">
            ${
              document.logoUrl
                ? `<img class="logo-image" src="${escapeHtml(document.logoUrl)}" alt="${escapeHtml(document.from.companyName)} logo" />`
                : `<div class="logo">${escapeHtml(companyMonogram(document.from.companyName))}</div>`
            }
            <div>
              <div class="title">${escapeHtml(document.title)}</div>
              <div class="status">${escapeHtml(document.status)}</div>
            </div>
          </div>
          <div class="number">No: ${escapeHtml(document.number)}</div>
        </div>
      </div>
      <div class="content">
        <div class="party-grid">
          <div>
            <div class="heading">Bill To:</div>
            <div class="party-lines">${billToLines.map((line) => `<div>${escapeHtml(line)}</div>`).join("")}</div>
          </div>
          <div class="right">
            <div class="heading">From:</div>
            <div class="party-lines">${fromLines.map((line) => `<div>${escapeHtml(line)}</div>`).join("")}</div>
          </div>
        </div>
        <div class="date"><strong>Date:</strong> ${escapeHtml(document.date)}</div>
        <table>
          <thead>
            <tr>
              <th>Description</th>
              <th class="qty">Qty</th>
              <th class="money">Price</th>
              <th class="money">Total</th>
            </tr>
          </thead>
          <tbody>${itemRows}</tbody>
        </table>
        <div class="subtotal">
          <div>Sub Total</div>
          <div>${escapeHtml(formatCurrency(document.totalZar))}</div>
        </div>
        <div class="note">
          <div class="heading" style="font-size:7mm;">Note:</div>
          <div class="note-lines">
            <div class="note-line"></div>
            <div class="note-line"></div>
            <div class="note-line"></div>
          </div>
        </div>
        <div class="payment">
          <div class="heading" style="font-size:7mm;">Banking Details</div>
          <div class="payment-grid">
            ${simplePaymentRows(document)
              .map(([label, value]) => `<strong>${escapeHtml(label)}</strong><span>${escapeHtml(value)}</span>`)
              .join("")}
          </div>
        </div>
      </div>
    </div>
  </body>
</html>`;
}

/** Banking rows of the simple quote layout from the document's own payment details; blanks are left out. */
function simplePaymentRows(document: QuoteDocumentData) {
  return (
    [
      ["Name:", document.payment.accountName ?? ""],
      ["Bank:", document.payment.bankName],
      ["Branch:", document.payment.branchName],
      ["Account No:", document.payment.accountNumber],
      ["Reference:", document.payment.reference],
      ["Terms:", document.invoiceDetails?.bankingTerms ?? ""],
    ] as const
  ).filter(([, value]) => value.trim() !== "");
}

/** "DISCOUNT (5%)" when the only discount is one percentage, else "DISCOUNT". */
function discountRowLabel(adjustments: Array<{ kind: "fee" | "discount"; amountZar: number; percent?: number }> | undefined) {
  const percent = singleDiscountPercentLabel(adjustments as never);
  return percent ? `DISCOUNT (${percent})` : "DISCOUNT";
}
