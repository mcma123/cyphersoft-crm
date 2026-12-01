import assert from "node:assert/strict";
import test from "node:test";

import {
  groupDealQuoteLinks,
  resolveDealQuoteAction,
  type DealQuoteLink,
} from "../src/features/deals/application/deal-quote-links.ts";

function quote(id: string, sourceDealId: string): DealQuoteLink {
  return {
    id,
    sourceDealId,
    quoteNumber: `QT${id}`,
    organization: "Example Organization",
    status: "Draft",
    date: "2026-10-02",
    total: 1_000,
    owner: "Sales User",
    updatedAt: "2026-10-02T10:00:00.000Z",
  };
}

test("groups accessible quote links by their source Deal", () => {
  const first = quote("0001", "deal-a");
  const second = quote("0002", "deal-b");
  const third = quote("0003", "deal-a");

  const grouped = groupDealQuoteLinks([first, second, third]);

  assert.deepEqual(grouped.get("deal-a"), [first, third]);
  assert.deepEqual(grouped.get("deal-b"), [second]);
});

test("disables viewing when no accessible quote is linked", () => {
  assert.deepEqual(resolveDealQuoteAction([]), { kind: "unavailable" });
});

test("opens the preview directly when exactly one quote is linked", () => {
  const linkedQuote = quote("0001", "deal-a");
  assert.deepEqual(resolveDealQuoteAction([linkedQuote]), {
    kind: "direct",
    quote: linkedQuote,
  });
});

test("opens a chooser when multiple quotes are linked", () => {
  const quotes = [quote("0001", "deal-a"), quote("0002", "deal-a")];
  assert.deepEqual(resolveDealQuoteAction(quotes), { kind: "choose", quotes });
});
