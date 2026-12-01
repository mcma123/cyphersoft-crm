// Dependency-free email signature rules shared by Convex functions, the browser, and tests.

/** Content-ID of the inline signature image attachment (referenced as `cid:crm-signature`). */
export const SIGNATURE_CONTENT_ID = "crm-signature";
/** Largest stored signature PNG accepted, in bytes. */
export const MAX_SIGNATURE_BYTES = 200 * 1024;
/** Widest the signature is drawn in an email, in CSS pixels. */
export const SIGNATURE_DISPLAY_MAX_WIDTH = 120;
/** Widest exported signature PNG, in image pixels; retain existing files at full resolution. */
export const SIGNATURE_EXPORT_MAX_WIDTH = 400;
export const SIGNATURE_CONTENT_TYPE = "image/png";
// Uploaded image signatures (e.g. a business-card banner): the browser converts them to PNG with the
// longest side at most 800px (2x for sharp display) and they show at up to 400px wide in emails.
export const SIGNATURE_UPLOAD_MAX_DIMENSION = 800;
export const MAX_UPLOADED_SIGNATURE_BYTES = 600 * 1024;
export const UPLOADED_SIGNATURE_DISPLAY_MAX_WIDTH = 400;
export type SignatureSource = "drawn" | "uploaded";
export const SIGNATURE_FILENAME = "signature.png";

export function escapeSignatureText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export type SignatureDimensions = { width?: number; height?: number; source?: SignatureSource };

export function signatureMaxDisplayWidth(source?: SignatureSource) {
  return source === "uploaded" ? UPLOADED_SIGNATURE_DISPLAY_MAX_WIDTH : SIGNATURE_DISPLAY_MAX_WIDTH;
}

export function maxSignatureBytes(source?: SignatureSource) {
  return source === "uploaded" ? MAX_UPLOADED_SIGNATURE_BYTES : MAX_SIGNATURE_BYTES;
}

export function signatureDisplayWidth(dimensions?: SignatureDimensions) {
  const width = dimensions?.width;
  if (typeof width !== "number" || !Number.isFinite(width) || width <= 0) {
    return signatureMaxDisplayWidth(dimensions?.source);
  }
  if (dimensions?.source === "uploaded") {
    return Math.max(1, Math.min(UPLOADED_SIGNATURE_DISPLAY_MAX_WIDTH, Math.round(width / 2)));
  }
  // Render at a quarter of stored width: half the previous display size, without resizing the PNG.
  return Math.max(1, Math.min(SIGNATURE_DISPLAY_MAX_WIDTH, Math.round(width / 4)));
}

/** Validates stored signature dimensions from untrusted input. Returns an error message or null. */
export function validateSignatureDimensions(width: number, height: number, source?: SignatureSource) {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return "Signature dimensions must be whole numbers.";
  }
  if (width < 1 || height < 1) return "The signature is empty.";
  const max = source === "uploaded" ? SIGNATURE_UPLOAD_MAX_DIMENSION : SIGNATURE_EXPORT_MAX_WIDTH;
  if (width > max || height > max) {
    return `Signatures must be at most ${max} pixels wide and tall.`;
  }
  return null;
}

/** Inline signature image pointing at the given source (a `cid:` reference or a URL). */
export function signatureImageHtml(
  senderName: string,
  src: string,
  dimensions?: SignatureDimensions,
) {
  const name = senderName.trim();
  const alt = name ? `${name} signature` : "Signature";
  return `<img src="${escapeSignatureText(src)}" alt="${escapeSignatureText(alt)}" width="${signatureDisplayWidth(dimensions)}" style="max-width:${signatureMaxDisplayWidth(dimensions?.source)}px;height:auto;display:block;margin-top:8px;border:0">`;
}

/** Signature HTML for an inline CID attachment (the default delivery format). */
export function signatureHtml(senderName: string, dimensions?: SignatureDimensions) {
  return signatureImageHtml(senderName, `cid:${SIGNATURE_CONTENT_ID}`, dimensions);
}

/** Signature HTML referencing a hosted image URL (fallback when inline attachments are unavailable). */
export function signatureHtmlFromUrl(
  senderName: string,
  url: string,
  dimensions?: SignatureDimensions,
) {
  return signatureImageHtml(senderName, url, dimensions);
}
