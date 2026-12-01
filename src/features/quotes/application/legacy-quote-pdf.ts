export type PdfTextToken = {
  text: string;
  page: number;
  x: number;
  y: number;
};

export type LegacyQuotePdfItem = {
  sourceDescription: string;
  quantity: number;
  unitPriceZar: number;
  lineTotalZar: number;
};

export type LegacyQuotePdf = {
  fileName: string;
  legacyQuoteNumber: string;
  quoteDate: string;
  contactName: string;
  suggestedOrganizationName: string;
  taxRatePercent: number;
  subtotalZar: number;
  taxZar: number;
  shippingZar: number;
  grandTotalZar: number;
  discountZar: number;
  pricesIncludeTax: boolean;
  items: LegacyQuotePdfItem[];
};

export type ApprovedPdfQuoteImportPayload = {
  legacyQuoteNumber: string;
  quoteDate: string;
  organizationName: string;
  contactName?: string;
  taxRatePercent: number;
  subtotalZar: number;
  taxZar: number;
  shippingZar: number;
  grandTotalZar: number;
  discountZar?: number;
  items: Array<{
    sourceDescription: string;
    quantity: number;
    unitPriceZar: number;
  }>;
};

type TextLine = {
  page: number;
  y: number;
  tokens: PdfTextToken[];
  text: string;
};

const moneyPattern = /^-?[\d,]+\.\d{2}$/;

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function money(value: string) {
  const parsed = Number.parseFloat(value.replace(/[^0-9.-]+/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function linesFromTokens(tokens: readonly PdfTextToken[]) {
  const lines: TextLine[] = [];
  for (const token of [...tokens].sort(
    (left, right) => left.page - right.page || right.y - left.y || left.x - right.x,
  )) {
    const line = lines.find(
      (candidate) => candidate.page === token.page && Math.abs(candidate.y - token.y) <= 1.5,
    );
    if (line) line.tokens.push(token);
    else lines.push({ page: token.page, y: token.y, tokens: [token], text: "" });
  }
  return lines.map((line) => {
    const ordered = line.tokens.sort((left, right) => left.x - right.x);
    return {
      ...line,
      tokens: ordered,
      text: ordered
        .map((token) => token.text.trim())
        .filter(Boolean)
        .join(" "),
    };
  });
}

function lineMoney(lines: readonly TextLine[], label: RegExp) {
  const line = lines.find((candidate) => label.test(candidate.text));
  if (!line) return null;
  const values = line.tokens
    .filter((token) => token.x >= 430 && moneyPattern.test(token.text.trim()))
    .map((token) => money(token.text.trim()))
    .filter((value): value is number => value !== null);
  return values.at(-1) ?? null;
}

function isoDate(value: string) {
  const match = value.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) throw new Error("The quote date could not be read from the PDF.");
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function normalizeName(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function organizationHintFromFileName(fileName: string) {
  return normalizeName(
    fileName
      .replace(/\.pdf$/i, "")
      .replace(/\s*\(\d+\)\s*$/, "")
      .replace(/\b(?:quote|quotation|estimate)\b.*$/i, "")
      .replace(
        /\b(?:cubroid|curriculum|training|mtiny|mbot2?|rover|robotics|ai|coding|blocks?)\b/gi,
        " ",
      ),
  );
}

function addressDetails(lines: readonly TextLine[], fileName: string) {
  const addressHeader = lines.find((line) => /^ADDRESS\b/i.test(line.text));
  const itemHeader = lines.find((line) => /\bDESCRIPTION\b/i.test(line.text));
  if (!addressHeader || !itemHeader) return { contactName: "", suggestedOrganizationName: "" };
  const addressLines = lines
    .filter(
      (line) =>
        line.page === addressHeader.page &&
        line.y < addressHeader.y - 2 &&
        line.y > itemHeader.y + 2,
    )
    .map((line) =>
      normalizeName(
        line.tokens
          .filter((token) => token.x < 210)
          .map((token) => token.text)
          .join(" "),
      ),
    )
    .filter(Boolean);
  const institutionPattern =
    /\b(?:organization|academy|college|primary|secondary|pre[- ]?(?:organization|primary|prep)|prep|centre|center|outreach|tutorial|educare|creche|daycare|nursery|institute)\b/i;
  const addressPattern =
    /^\d|\b(?:road|rd|street|st|avenue|ave|drive|dr|lane|ln|extension|boulevard|blvd)\b/i;
  const organizationIndex = addressLines.findIndex((line) => institutionPattern.test(line));
  if (organizationIndex < 0) {
    return {
      contactName: addressLines.find((line) => !addressPattern.test(line)) ?? "",
      suggestedOrganizationName: organizationHintFromFileName(fileName) || addressLines[0] || "",
    };
  }
  const resolvedOrganizationIndex = organizationIndex;
  const accountName = addressLines[resolvedOrganizationIndex] ?? "";
  const contactName =
    addressLines.find(
      (line, index) =>
        index !== resolvedOrganizationIndex &&
        !institutionPattern.test(line) &&
        !addressPattern.test(line) &&
        !line.includes(","),
    ) ?? "";
  return {
    contactName,
    suggestedOrganizationName: accountName,
  };
}

function itemRows(
  tokens: readonly PdfTextToken[],
  pricesIncludeTax: boolean,
  taxRatePercent: number,
) {
  const lines = linesFromTokens(tokens);
  const items: LegacyQuotePdfItem[] = [];
  const pages = Array.from(new Set(tokens.map((token) => token.page)));
  for (const page of pages) {
    const pageLines = lines.filter((line) => line.page === page);
    const header = pageLines.find(
      (line) => /\bDESCRIPTION\b/i.test(line.text) && /\bQTY\b/i.test(line.text),
    );
    if (!header) continue;
    const footer = pageLines.find(
      (line) =>
        line.y < header.y &&
        (/Banking Details/i.test(line.text) || /\bSUBTOTAL\b/i.test(line.text)),
    );
    const bottom = footer?.y ?? 0;
    const anchors = pageLines
      .filter((line) => line.y < header.y - 2 && line.y > bottom + 2)
      .filter((line) =>
        line.tokens.some((token) => token.x >= 530 && moneyPattern.test(token.text.trim())),
      )
      .sort((left, right) => right.y - left.y);

    for (const [index, anchor] of anchors.entries()) {
      const quantityToken = anchor.tokens.find(
        (token) => token.x >= 410 && token.x < 455 && /^\d+(?:\.\d+)?$/.test(token.text.trim()),
      );
      const rateToken = anchor.tokens.find(
        (token) => token.x >= 455 && token.x < 530 && moneyPattern.test(token.text.trim()),
      );
      const amountToken = anchor.tokens.find(
        (token) => token.x >= 530 && moneyPattern.test(token.text.trim()),
      );
      const quantity = quantityToken ? Number(quantityToken.text.trim()) : Number.NaN;
      const rawRate = rateToken ? money(rateToken.text.trim()) : null;
      const rawAmount = amountToken ? money(amountToken.text.trim()) : null;
      if (!Number.isFinite(quantity) || quantity <= 0 || rawRate === null || rawAmount === null)
        continue;

      const nextY = anchors[index + 1]?.y ?? bottom;
      const descriptionTokens = tokens.filter(
        (token) => token.page === page && token.y <= anchor.y + 1.5 && token.y > nextY + 1.5,
      );
      const shortDescription = normalizeName(
        descriptionTokens
          .filter((token) => token.x >= 90 && token.x < 220)
          .sort((left, right) => right.y - left.y || left.x - right.x)
          .map((token) => token.text)
          .join(" "),
      );
      const longDescription = normalizeName(
        descriptionTokens
          .filter((token) => token.x >= 220 && token.x < 410)
          .sort((left, right) => right.y - left.y || left.x - right.x)
          .map((token) => token.text)
          .join(" "),
      );
      const sourceDescription = shortDescription || longDescription;
      if (!sourceDescription) continue;
      const factor = pricesIncludeTax ? 1 + taxRatePercent / 100 : 1;
      const unitPriceZar = roundMoney(rawRate / factor);
      items.push({
        sourceDescription,
        quantity,
        unitPriceZar,
        lineTotalZar: roundMoney(unitPriceZar * quantity),
      });
    }
  }
  return items;
}

export function parseLegacyQuotePdfTokens(
  tokens: readonly PdfTextToken[],
  fileName: string,
): LegacyQuotePdf {
  const lines = linesFromTokens(tokens);
  const fullText = lines.map((line) => line.text).join("\n");
  if (/^\s*(?:(?:pro[ -]?forma|tax)\s+)?invoice\s*$/im.test(fullText)) {
    throw new Error(
      "Only quotes and estimates can be imported; invoices and pro-formas are excluded.",
    );
  }
  if (!/^\s*(?:quote|quotation|estimate)\s*$/im.test(fullText)) {
    throw new Error("This PDF is not recognized as a quote or estimate.");
  }

  const identityLine = lines.find((line) =>
    /\b(?:QUOTE|QUOTATION|ESTIMATE)\s+\d+\b/i.test(line.text),
  );
  const legacyQuoteNumber = identityLine?.text.match(
    /\b(?:QUOTE|QUOTATION|ESTIMATE)\s+(\d+)\b/i,
  )?.[1];
  if (!legacyQuoteNumber)
    throw new Error("The legacy quote number could not be read from the PDF.");
  const dateLine = lines.find(
    (line) =>
      line.tokens.some((token) => token.x >= 430 && /^DATE$/i.test(token.text.trim())) &&
      /\d{2}\/\d{2}\/\d{4}/.test(line.text),
  );
  const quoteDate = isoDate(dateLine?.text ?? "");
  const pricesIncludeTax = /\bINCLUDES TAX\b/i.test(fullText);
  const rateMatch = fullText.match(/VAT\s*@\s*(\d+(?:\.\d+)?)%/i);
  const taxRatePercent = rateMatch ? Number(rateMatch[1]) : 15;
  const taxZar = lineMoney(lines, /\bTAX\b/i) ?? lineMoney(lines, /\bINCLUDES TAX\b/i) ?? 0;
  const shippingZar = lineMoney(lines, /\bSHIPPING\b/i) ?? 0;
  const grandTotalLine = lines.find((line) => /\bZAR\s+[\d,]+\.\d{2}\b/i.test(line.text));
  const grandTotalZar = grandTotalLine
    ? money(grandTotalLine.text.match(/ZAR\s+([\d,]+\.\d{2})/i)?.[1] ?? "")
    : null;
  if (grandTotalZar === null) throw new Error("The grand total could not be read from the PDF.");
  const subtotalZar = pricesIncludeTax
    ? roundMoney(grandTotalZar - taxZar - shippingZar)
    : lineMoney(lines, /\bSUBTOTAL\b/i);
  if (subtotalZar === null || subtotalZar < 0)
    throw new Error("The subtotal could not be read from the PDF.");
  const items = itemRows(tokens, pricesIncludeTax, taxRatePercent);
  if (!items.length) throw new Error("No valid product lines could be read from the PDF.");
  const lineSubtotalZar = roundMoney(items.reduce((sum, item) => sum + item.lineTotalZar, 0));
  const difference = roundMoney(lineSubtotalZar - subtotalZar);
  if (difference < -0.11)
    throw new Error("The extracted product lines are lower than the PDF subtotal.");
  const discountZar = difference > 0.11 ? difference : 0;
  const address = addressDetails(lines, fileName);
  return {
    fileName,
    legacyQuoteNumber,
    quoteDate,
    ...address,
    taxRatePercent,
    subtotalZar,
    taxZar,
    shippingZar,
    grandTotalZar,
    discountZar,
    pricesIncludeTax,
    items,
  };
}

export async function parseLegacyQuotePdfFile(file: File) {
  const [pdfjs, workerModule] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  if (typeof workerModule.default === "string") {
    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const document = await task.promise;
  const tokens: PdfTextToken[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        tokens.push({
          text: item.str,
          page: pageNumber,
          x: item.transform[4],
          y: item.transform[5],
        });
      }
    }
  } finally {
    await document.destroy();
  }
  return parseLegacyQuotePdfTokens(tokens, file.name);
}
