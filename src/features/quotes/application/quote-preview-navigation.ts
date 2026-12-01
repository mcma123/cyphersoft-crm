export type PreviewTarget =
  | { kind: "quote"; id: string }
  | { kind: "invoice"; id: string }
  | { kind: "deliveryNote"; id: string }
  | null;

export function resolveQuotePreviewTarget(
  current: PreviewTarget,
  requestedQuoteId: string | undefined,
  accessibleQuoteId: string | undefined,
): PreviewTarget {
  // Without a deep link, row actions own the preview state.
  if (!requestedQuoteId) return current;
  // Wait for authorized workspace/review data before fetching a document.
  if (accessibleQuoteId !== requestedQuoteId) return null;
  if (current?.kind === "quote" && current.id === requestedQuoteId) return current;
  return { kind: "quote", id: requestedQuoteId };
}
