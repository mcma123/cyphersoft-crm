import type { jsPDF } from "jspdf";

/**
 * Draws the company logo (a PNG/JPEG data URI) right-aligned in a box, keeping its aspect ratio.
 * Shared by the browser and emailed document PDFs and the statement PDF. No logo: nothing drawn.
 */
export function drawDocumentLogo(
  pdf: jsPDF,
  dataUri: string | null | undefined,
  box: { right: number; top: number; maxWidth: number; maxHeight: number },
) {
  if (!dataUri) return;
  let properties: { width: number; height: number; fileType: string };
  try {
    properties = pdf.getImageProperties(dataUri);
  } catch (error) {
    // An unreadable image must not block the document: it is printed without the logo.
    console.warn("Company logo could not be read; the PDF is printed without it.", error);
    return;
  }
  if (!properties.width || !properties.height) return;
  const scale = Math.min(box.maxWidth / properties.width, box.maxHeight / properties.height);
  const width = properties.width * scale;
  const height = properties.height * scale;
  pdf.addImage(dataUri, properties.fileType, box.right - width, box.top, width, height);
}

/** The company initial for layouts that print a monogram instead of a logo. */
export function companyMonogram(companyName: string) {
  return (companyName.trim().charAt(0) || "C").toUpperCase();
}
