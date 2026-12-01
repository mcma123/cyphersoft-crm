import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveQuotePreviewTarget,
  type PreviewTarget,
} from "../src/features/quotes/application/quote-preview-navigation.ts";

test("opens a deal quote only after authorized query data arrives", () => {
  assert.equal(resolveQuotePreviewTarget(null, "quote-a", undefined), null);
  assert.deepEqual(resolveQuotePreviewTarget(null, "quote-a", "quote-a"), {
    kind: "quote",
    id: "quote-a",
  });
});

test("repeated query updates preserve preview identity instead of scheduling updates", () => {
  const initial: PreviewTarget = { kind: "quote", id: "quote-a" };
  let current = initial;
  for (let render = 0; render < 100; render += 1) {
    current = resolveQuotePreviewTarget(current, "quote-a", "quote-a");
    assert.equal(current, initial);
  }
});

test("switching links clears an old document while the next quote loads", () => {
  const previous: PreviewTarget = { kind: "quote", id: "quote-a" };
  assert.equal(resolveQuotePreviewTarget(previous, "quote-b", undefined), null);
  assert.deepEqual(resolveQuotePreviewTarget(previous, "quote-b", "quote-b"), {
    kind: "quote",
    id: "quote-b",
  });
});

test("unknown or inaccessible quote IDs never become preview targets", () => {
  assert.equal(resolveQuotePreviewTarget(null, "inaccessible", undefined), null);
  assert.equal(resolveQuotePreviewTarget(null, "inaccessible", "quote-a"), null);
});

test("removing the link after closing does not reopen the preview", () => {
  assert.equal(resolveQuotePreviewTarget(null, undefined, "quote-a"), null);
});

test("without a deep link manual quote, invoice and delivery-note previews stay open", () => {
  for (const kind of ["quote", "invoice", "deliveryNote"] as const) {
    const current: PreviewTarget = { kind, id: "document-a" };
    assert.equal(resolveQuotePreviewTarget(current, undefined, undefined), current);
  }
});
